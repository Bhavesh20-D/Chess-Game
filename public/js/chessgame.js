"use strict";

/*
=====================================================
REAL-TIME CHESS - CLIENT
=====================================================
Features:
- Socket.IO multiplayer
- Room system
- White / Black roles
- Spectator support
- Drag & drop
- Move history
- Check / Checkmate / Draw / Stalemate
- Resignation
- Timeout
- 10-minute timers
- Reconnection handling
- Copy game link
- New game
=====================================================
*/

// =====================================================
// CHECK CHESS.JS
// =====================================================

if (!window.Chess) {
  console.error("Chess.js is NOT loaded.");
} else {
  console.log("Chess.js loaded successfully.");
}

// =====================================================
// SOCKET
// =====================================================

const socket = io();

// =====================================================
// CHESS
// =====================================================

const chess = window.Chess ? new window.Chess() : null;

// =====================================================
// GLOBAL STATE
// =====================================================

let playerRole = null;
let roomId = null;

let gameStarted = false;
let gameOver = false;

let currentGameStatus = "waiting";
let currentWinner = null;

let moveHistory = [];

let draggedPiece = null;
let sourceSquare = null;

let reconnecting = false;

let lastAlertKey = null;

// =====================================================
// TIMER STATE
// =====================================================

const INITIAL_TIME = 10 * 60 * 1000;

let whiteTime = INITIAL_TIME;
let blackTime = INITIAL_TIME;

let activeColor = null;

let timerLastSync = null;

// =====================================================
// DOM ELEMENTS
// =====================================================

const boardElement = document.querySelector("#chessboard");

const turnPlayerElement = document.querySelector("#turnPlayer");

const moveHistoryElement = document.querySelector("#moveHistory");

const movesCountElement = document.querySelector("#movesCount");

const newGameButton = document.querySelector("#newGameBtn");

const resignButton = document.querySelector("#resignBtn");

const copyLinkButton = document.querySelector("#copyLinkBtn");

const roomIdElement = document.querySelector("#roomId");

const gameStatusElement = document.querySelector("#gameStatus");

// =====================================================
// PLAYER ELEMENTS
// =====================================================

const whitePlayerName = document.querySelector("#whitePlayerName");

const whitePlayerRole = document.querySelector("#whitePlayerRole");

const whitePlayerStatus = document.querySelector("#whitePlayerStatus");

const whiteStatusDot = document.querySelector("#whiteStatusDot");

const blackPlayerName = document.querySelector("#blackPlayerName");

const blackPlayerRole = document.querySelector("#blackPlayerRole");

const blackPlayerStatus = document.querySelector("#blackPlayerStatus");

const blackStatusDot = document.querySelector("#blackStatusDot");

// =====================================================
// TIMER ELEMENTS
// =====================================================

let whiteTimerElement = null;
let blackTimerElement = null;

let whiteTimerCard = null;
let blackTimerCard = null;

// =====================================================
// PLAYER ID
// =====================================================

function getPlayerId() {
  let id = sessionStorage.getItem("chessPlayerId");

  if (!id) {
    id =
      "player_" +
      Date.now() +
      "_" +
      Math.random().toString(36).substring(2, 10);

    sessionStorage.setItem("chessPlayerId", id);
  }

  return id;
}

const playerId = getPlayerId();

console.log("MY PLAYER ID:", playerId);

// =====================================================
// ROOM ID
// =====================================================

function getRoomId() {
  const params = new URLSearchParams(window.location.search);

  let room = params.get("room");

  if (!room) {
    room = Math.random().toString(36).substring(2, 8).toUpperCase();

    window.history.replaceState(
      {},
      "",
      `${window.location.pathname}?room=${room}`,
    );
  }

  return room.trim().toUpperCase();
}

roomId = getRoomId();

console.log("ROOM ID:", roomId);

// =====================================================
// UPDATE ROOM UI
// =====================================================

function updateRoomUI() {
  if (roomIdElement) {
    roomIdElement.innerText = roomId;
  }
}

// =====================================================
// UPDATE GAME STATUS
// =====================================================

function updateGameStatus(status) {
  if (gameStatusElement) {
    gameStatusElement.innerText = status;
  }
}

// =====================================================
// BOARD ORIENTATION
// =====================================================

function applyBoardOrientation() {
  if (!boardElement) {
    return;
  }

  boardElement.classList.remove("flipped");

  if (playerRole === "b") {
    boardElement.classList.add("flipped");
  }
}

// =====================================================
// CHESS.JS COMPATIBILITY
// =====================================================

function isCheckmate() {
  if (!chess) {
    return false;
  }

  if (typeof chess.isCheckmate === "function") {
    return chess.isCheckmate();
  }

  if (typeof chess.in_checkmate === "function") {
    return chess.in_checkmate();
  }

  return false;
}

function isDraw() {
  if (!chess) {
    return false;
  }

  if (typeof chess.isDraw === "function") {
    return chess.isDraw();
  }

  if (typeof chess.in_draw === "function") {
    return chess.in_draw();
  }

  return false;
}

function isStalemate() {
  if (!chess) {
    return false;
  }

  if (typeof chess.isStalemate === "function") {
    return chess.isStalemate();
  }

  if (typeof chess.in_stalemate === "function") {
    return chess.in_stalemate();
  }

  return false;
}

function isCheck() {
  if (!chess) {
    return false;
  }

  if (typeof chess.isCheck === "function") {
    return chess.isCheck();
  }

  if (typeof chess.in_check === "function") {
    return chess.in_check();
  }

  return false;
}

// =====================================================
// CREATE TIMER UI
// =====================================================

function createTimerUI() {
  /*
    If you already have these elements in EJS,
    we will use them.
    */

  whiteTimerElement = document.querySelector("#whiteTimer");

  blackTimerElement = document.querySelector("#blackTimer");

  if (whiteTimerElement && blackTimerElement) {
    whiteTimerCard = whiteTimerElement.closest(".chess-timer-card");

    blackTimerCard = blackTimerElement.closest(".chess-timer-card");

    return;
  }

  // -----------------------------------------------
  // CREATE TIMER STYLE
  // -----------------------------------------------

  const style = document.createElement("style");

  style.innerHTML = `

        #chessTimerContainer {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 10px;
            margin-bottom: 15px;
        }

        .chess-timer-card {
            background: #18181b;
            border: 1px solid #3f3f46;
            border-radius: 10px;
            padding: 12px;
            text-align: center;
            transition: 0.2s ease;
        }

        .chess-timer-card.active {
            border-color: #22c55e;
            box-shadow:
                0 0 10px
                rgba(34,197,94,0.25);
        }

        .chess-timer-label {
            color: #a1a1aa;
            font-size: 12px;
            text-transform: uppercase;
            margin-bottom: 4px;
        }

        .chess-timer {
            font-family: monospace;
            font-size: 26px;
            font-weight: 700;
            color: #f4f4f5;
        }

        .chess-timer.warning {
            color: #facc15;
        }

        .chess-timer.danger {
            color: #ef4444;
        }

        @media(max-width:600px) {

            #chessTimerContainer {
                gap: 6px;
            }

            .chess-timer {
                font-size: 20px;
            }
        }

    `;

  document.head.appendChild(style);

  // -----------------------------------------------
  // CREATE HTML
  // -----------------------------------------------

  const container = document.createElement("div");

  container.id = "chessTimerContainer";

  container.innerHTML = `

        <div
            class="chess-timer-card"
            id="whiteTimerCard"
        >

            <div class="chess-timer-label">
                White
            </div>

            <div
                class="chess-timer"
                id="whiteTimer"
            >
                10:00
            </div>

        </div>


        <div
            class="chess-timer-card"
            id="blackTimerCard"
        >

            <div class="chess-timer-label">
                Black
            </div>

            <div
                class="chess-timer"
                id="blackTimer"
            >
                10:00
            </div>

        </div>

    `;

  /*
    Put timer before the game status.
    */

  if (gameStatusElement) {
    const parent = gameStatusElement.parentElement;

    if (parent) {
      parent.parentElement.insertBefore(container, parent);
    } else {
      document.body.prepend(container);
    }
  } else {
    document.body.prepend(container);
  }

  whiteTimerElement = document.querySelector("#whiteTimer");

  blackTimerElement = document.querySelector("#blackTimer");

  whiteTimerCard = document.querySelector("#whiteTimerCard");

  blackTimerCard = document.querySelector("#blackTimerCard");
}

// =====================================================
// INITIALIZE
// =====================================================

function initializeGame() {
  if (!chess) {
    updateGameStatus("Chess.js failed to load");

    return;
  }

  createTimerUI();

  updateRoomUI();

  applyBoardOrientation();

  updatePlayerCards();

  renderTimers();

  renderBoard();

  updateTurn();

  renderMoveHistory();

  console.log("Game initialized.");
}

// =====================================================
// SOCKET CONNECT
// =====================================================

socket.on("connect", () => {
  console.log("Socket connected:", socket.id);

  reconnecting = false;

  updateGameStatus("Connected");

  console.log("Joining room:", roomId);

  socket.emit("joinGame", {
    roomId,
    playerId,
  });
});

// =====================================================
// SOCKET DISCONNECT
// =====================================================

socket.on("disconnect", () => {
  console.log("Socket disconnected.");

  reconnecting = true;

  /*
        Stop local timer.
        Server remains source of truth.
        */

  activeColor = null;

  timerLastSync = null;

  updateGameStatus("Connection lost — reconnecting...");

  renderTimers();
});

// =====================================================
// ROOM INFO
// =====================================================

socket.on("roomInfo", (data) => {
  if (data && data.roomId) {
    roomId = data.roomId.toUpperCase();

    updateRoomUI();
  }
});

// =====================================================
// PLAYER ROLE
// =====================================================

socket.on("playerRole", (role) => {
  console.log("SERVER ASSIGNED ROLE:", role);

  if (role !== "w" && role !== "b") {
    console.error("Invalid player role:", role);

    return;
  }

  playerRole = role;

  applyBoardOrientation();

  updatePlayerCards();

  renderBoard();

  updateTurn();
});

// =====================================================
// SPECTATOR
// =====================================================

socket.on("spectatorRole", () => {
  console.log("Spectator mode");

  playerRole = null;

  gameStarted = true;

  activeColor = null;

  timerLastSync = null;

  updateGameStatus("Spectator");

  updatePlayerCards();

  applyBoardOrientation();

  renderBoard();

  updateTurn();
});

// =====================================================
// PLAYERS UPDATE
// =====================================================

socket.on("playersUpdate", (players) => {
  console.log("Players update:", players);

  updatePlayerCards(players);

  if (!players) {
    return;
  }

  /*
        Support different server formats.
        */

  const whiteConnected = players.whiteConnected ?? !!players.white;

  const blackConnected = players.blackConnected ?? !!players.black;

  const bothOnline = whiteConnected && blackConnected;

  if (!gameOver) {
    if (bothOnline) {
      gameStarted = true;

      currentGameStatus = "playing";

      updateGameStatus("Game in progress");
    } else {
      gameStarted = false;

      activeColor = null;

      timerLastSync = null;

      updateGameStatus(playerRole ? "Waiting for opponent" : "Spectator");
    }
  }

  updateTurn();

  renderTimers();

  renderBoard();
});

// =====================================================
// GAME STARTED
// =====================================================

socket.on("gameStarted", () => {
  console.log("Game started");

  gameStarted = true;

  gameOver = false;

  currentGameStatus = "playing";

  currentWinner = null;

  updateGameStatus("Game in progress");

  updateTurn();

  renderTimers();

  renderBoard();
});

// =====================================================
// GAME STATE
// =====================================================

socket.on("gameState", (gameState) => {
  if (!chess || !gameState) {
    return;
  }

  try {
    // -----------------------------------------
    // LOAD FEN
    // -----------------------------------------

    if (gameState.fen) {
      chess.load(gameState.fen);
    }

    // -----------------------------------------
    // MOVE HISTORY
    // -----------------------------------------

    if (Array.isArray(gameState.moves)) {
      moveHistory = gameState.moves;
    }

    // -----------------------------------------
    // GAME STATUS
    // -----------------------------------------

    currentGameStatus = gameState.status || "waiting";

    currentWinner = gameState.winner || null;

    switch (currentGameStatus) {
      // =====================================
      // WAITING
      // =====================================

      case "waiting":
        gameStarted = false;

        gameOver = false;

        activeColor = null;

        timerLastSync = null;

        updateGameStatus(playerRole ? "Waiting for opponent" : "Spectator");

        break;

      // =====================================
      // PLAYING
      // =====================================

      case "playing":
        gameStarted = true;

        gameOver = false;

        updateGameStatus(gameState.inCheck ? "Check" : "Game in progress");

        break;

      // =====================================
      // CHECKMATE
      // =====================================

      case "checkmate":
        gameStarted = true;

        gameOver = true;

        activeColor = null;

        timerLastSync = null;

        updateGameStatus("Checkmate");

        break;

      // =====================================
      // STALEMATE
      // =====================================

      case "stalemate":
        gameStarted = true;

        gameOver = true;

        activeColor = null;

        timerLastSync = null;

        updateGameStatus("Stalemate");

        break;

      // =====================================
      // DRAW
      // =====================================

      case "draw":
        gameStarted = true;

        gameOver = true;

        activeColor = null;

        timerLastSync = null;

        updateGameStatus("Draw");

        break;

      // =====================================
      // TIMEOUT
      // =====================================

      case "timeout":
        gameStarted = true;

        gameOver = true;

        activeColor = null;

        timerLastSync = null;

        updateGameStatus("Time Out");

        break;

      // =====================================
      // RESIGNED
      // =====================================

      case "resigned":
        gameStarted = true;

        gameOver = true;

        activeColor = null;

        timerLastSync = null;

        updateGameStatus("Game Over");

        break;

      // =====================================
      // OLD GAME OVER
      // =====================================

      case "gameOver":
        gameStarted = true;

        gameOver = true;

        activeColor = null;

        timerLastSync = null;

        updateGameStatus("Game Over");

        break;

      // =====================================
      // UNKNOWN
      // =====================================

      default:
        console.warn("Unknown game status:", currentGameStatus);
    }

    renderMoveHistory();

    applyBoardOrientation();

    renderBoard();

    updateTurn();

    handleGameStatus(gameState);
  } catch (error) {
    console.error("Game state error:", error);
  }
});

// =====================================================
// TIMER UPDATE FROM SERVER
// =====================================================

socket.on("timerUpdate", (data) => {
  if (!data) {
    return;
  }

  if (typeof data.whiteTime === "number") {
    whiteTime = Math.max(0, data.whiteTime);
  }

  if (typeof data.blackTime === "number") {
    blackTime = Math.max(0, data.blackTime);
  }

  activeColor = data.activeColor || null;

  timerLastSync = Date.now();

  renderTimers();
});

// =====================================================
// INVALID MOVE
// =====================================================

socket.on("invalidMove", (message) => {
  console.log("Invalid move:", message);

  draggedPiece = null;

  sourceSquare = null;

  if (typeof message === "string") {
    updateGameStatus(message);
  }

  renderBoard();
});

// =====================================================
// OPPONENT DISCONNECTED
// =====================================================

socket.on("opponentDisconnected", (data) => {
  console.log("Opponent disconnected:", data);

  /*
        IMPORTANT:
        Never reset playerRole here.
        */

  gameStarted = false;

  activeColor = null;

  timerLastSync = null;

  if (!gameOver) {
    updateGameStatus("Opponent disconnected");
  }

  if (data && data.players) {
    updatePlayerCards(data.players);
  }

  renderTimers();

  applyBoardOrientation();

  renderBoard();

  updateTurn();
});

// =====================================================
// GAME OVER
// =====================================================

socket.on("gameOver", (data) => {
  console.log("Game over:", data);

  gameStarted = true;

  gameOver = true;

  currentGameStatus = data?.status || "gameOver";

  currentWinner = data?.winner || null;

  activeColor = null;

  timerLastSync = null;

  if (data?.status === "timeout") {
    updateGameStatus("Time Out");
  } else if (data?.status === "resigned") {
    updateGameStatus("Game Over");
  } else {
    updateGameStatus("Game Over");
  }

  handleGameOverMessage(data);

  renderTimers();

  renderBoard();

  updateTurn();
});

// =====================================================
// SERVER ERROR
// =====================================================

socket.on("errorMessage", (message) => {
  console.error("Server error:", message);

  updateGameStatus(message);
});

// =====================================================
// UPDATE PLAYER CARDS
// =====================================================

function updatePlayerCards(players = null) {
  if (!players) {
    players = {
      whiteConnected: playerRole === "w",

      blackConnected: playerRole === "b",
    };
  }

  const whiteConnected = players.whiteConnected ?? !!players.white;

  const blackConnected = players.blackConnected ?? !!players.black;

  // -----------------------------------------------
  // WHITE
  // -----------------------------------------------

  if (whitePlayerName) {
    whitePlayerName.innerText = playerRole === "w" ? "You" : "White Player";
  }

  if (whitePlayerRole) {
    whitePlayerRole.innerText = playerRole === "w" ? "White" : "Opponent";
  }

  if (whitePlayerStatus) {
    whitePlayerStatus.innerText = whiteConnected ? "Online" : "Offline";
  }

  if (whiteStatusDot) {
    whiteStatusDot.style.background = whiteConnected ? "#22c55e" : "#71717a";

    whiteStatusDot.style.boxShadow = whiteConnected
      ? "0 0 8px #22c55e"
      : "none";
  }

  // -----------------------------------------------
  // BLACK
  // -----------------------------------------------

  if (blackPlayerName) {
    blackPlayerName.innerText = playerRole === "b" ? "You" : "Black Player";
  }

  if (blackPlayerRole) {
    blackPlayerRole.innerText = playerRole === "b" ? "Black" : "Opponent";
  }

  if (blackPlayerStatus) {
    blackPlayerStatus.innerText = blackConnected ? "Online" : "Offline";
  }

  if (blackStatusDot) {
    blackStatusDot.style.background = blackConnected ? "#22c55e" : "#71717a";

    blackStatusDot.style.boxShadow = blackConnected
      ? "0 0 8px #22c55e"
      : "none";
  }
}

// =====================================================
// RENDER BOARD
// =====================================================

function renderBoard() {
  if (!chess || !boardElement) {
    return;
  }

  const board = chess.board();

  boardElement.innerHTML = "";

  board.forEach((row, rowIndex) => {
    row.forEach((square, colIndex) => {
      const squareElement = document.createElement("div");

      squareElement.classList.add("square");

      squareElement.classList.add(
        (rowIndex + colIndex) % 2 === 0 ? "light" : "dark",
      );

      squareElement.dataset.row = rowIndex;

      squareElement.dataset.col = colIndex;

      // ---------------------------------
      // PIECE
      // ---------------------------------

      if (square) {
        const pieceElement = document.createElement("div");

        pieceElement.classList.add("piece");

        pieceElement.classList.add(square.color === "w" ? "white" : "black");

        pieceElement.innerText = getPieceUnicode(square);

        pieceElement.draggable =
          !gameOver &&
          gameStarted &&
          playerRole === square.color &&
          chess.turn() === playerRole;

        // -----------------------------
        // DRAG START
        // -----------------------------

        pieceElement.addEventListener("dragstart", (event) => {
          if (!gameStarted || gameOver) {
            event.preventDefault();

            return;
          }

          if (playerRole !== square.color) {
            event.preventDefault();

            return;
          }

          if (chess.turn() !== playerRole) {
            event.preventDefault();

            return;
          }

          draggedPiece = pieceElement;

          sourceSquare = {
            row: rowIndex,

            col: colIndex,
          };

          pieceElement.classList.add("dragging");

          event.dataTransfer.setData("text/plain", "");
        });

        // -----------------------------
        // DRAG END
        // -----------------------------

        pieceElement.addEventListener("dragend", () => {
          draggedPiece = null;

          sourceSquare = null;

          pieceElement.classList.remove("dragging");
        });

        squareElement.appendChild(pieceElement);
      }

      // ---------------------------------
      // DRAG OVER
      // ---------------------------------

      squareElement.addEventListener("dragover", (event) => {
        if (gameStarted && !gameOver) {
          event.preventDefault();
        }
      });

      // ---------------------------------
      // DROP
      // ---------------------------------

      squareElement.addEventListener("drop", (event) => {
        event.preventDefault();

        if (!draggedPiece || !sourceSquare) {
          return;
        }

        const targetSquare = {
          row: parseInt(squareElement.dataset.row),

          col: parseInt(squareElement.dataset.col),
        };

        handleMove(sourceSquare, targetSquare);
      });

      boardElement.appendChild(squareElement);
    });
  });

  applyBoardOrientation();
}

// =====================================================
// HANDLE MOVE
// =====================================================

function handleMove(source, target) {
  if (!chess || !source || !target) {
    return;
  }

  if (!gameStarted || gameOver) {
    return;
  }

  if (!playerRole) {
    return;
  }

  if (chess.turn() !== playerRole) {
    return;
  }

  const from = `${String.fromCharCode(97 + source.col)}${8 - source.row}`;

  const to = `${String.fromCharCode(97 + target.col)}${8 - target.row}`;

  const move = {
    from,

    to,

    promotion: "q",
  };

  console.log("Sending move:", move);

  socket.emit("move", {
    roomId,
    move,
  });

  draggedPiece = null;

  sourceSquare = null;
}

// =====================================================
// PIECE UNICODE
// =====================================================

function getPieceUnicode(piece) {
  const whitePieces = {
    p: "♙",

    r: "♖",

    n: "♘",

    b: "♗",

    q: "♕",

    k: "♔",
  };

  const blackPieces = {
    p: "♟",

    r: "♜",

    n: "♞",

    b: "♝",

    q: "♛",

    k: "♚",
  };

  return piece.color === "w"
    ? whitePieces[piece.type]
    : blackPieces[piece.type];
}

// =====================================================
// UPDATE TURN
// =====================================================

function updateTurn() {
  if (!turnPlayerElement || !chess) {
    return;
  }

  // -----------------------------------------------
  // WAITING
  // -----------------------------------------------

  if (!gameStarted) {
    turnPlayerElement.innerText = playerRole
      ? "Waiting for opponent..."
      : "Spectator";

    return;
  }

  // -----------------------------------------------
  // CHECKMATE
  // -----------------------------------------------

  if (currentGameStatus === "checkmate" || isCheckmate()) {
    const winner = currentWinner
      ? currentWinner === "w"
        ? "White"
        : "Black"
      : chess.turn() === "w"
        ? "Black"
        : "White";

    turnPlayerElement.innerText = `${winner} wins`;

    return;
  }

  // -----------------------------------------------
  // TIMEOUT
  // -----------------------------------------------

  if (currentGameStatus === "timeout") {
    const winner = currentWinner === "w" ? "White" : "Black";

    turnPlayerElement.innerText = `${winner} wins`;

    return;
  }

  // -----------------------------------------------
  // RESIGN
  // -----------------------------------------------

  if (currentGameStatus === "resigned") {
    const winner = currentWinner === "w" ? "White" : "Black";

    turnPlayerElement.innerText = `${winner} wins`;

    return;
  }

  // -----------------------------------------------
  // STALEMATE
  // -----------------------------------------------

  if (currentGameStatus === "stalemate") {
    turnPlayerElement.innerText = "Stalemate";

    return;
  }

  // -----------------------------------------------
  // DRAW
  // -----------------------------------------------

  if (currentGameStatus === "draw") {
    turnPlayerElement.innerText = "Game Drawn";

    return;
  }

  // -----------------------------------------------
  // GAME OVER
  // -----------------------------------------------

  if (gameOver) {
    turnPlayerElement.innerText = "Game Over";

    return;
  }

  // -----------------------------------------------
  // NORMAL TURN
  // -----------------------------------------------

  if (chess.turn() === "w") {
    turnPlayerElement.innerText = "White's Turn";
  } else {
    turnPlayerElement.innerText = "Black's Turn";
  }
}

// =====================================================
// MOVE HISTORY
// =====================================================

function renderMoveHistory() {
  if (!moveHistoryElement) {
    return;
  }

  if (moveHistory.length === 0) {
    moveHistoryElement.innerHTML = `

            <div
                class="
                    text-center
                    text-zinc-600
                    text-sm
                    py-10
                "
            >
                No moves yet
            </div>

        `;

    if (movesCountElement) {
      movesCountElement.innerText = "0 moves";
    }

    return;
  }

  moveHistoryElement.innerHTML = "";

  for (let i = 0; i < moveHistory.length; i += 2) {
    const whiteMove = moveHistory[i];

    const blackMove = moveHistory[i + 1];

    const row = document.createElement("div");

    row.classList.add("move-row");

    const number = document.createElement("div");

    number.classList.add("move-number");

    number.innerText = `${Math.floor(i / 2) + 1}.`;

    const white = document.createElement("div");

    white.classList.add("move");

    white.innerText = whiteMove ? whiteMove.san : "";

    const black = document.createElement("div");

    black.classList.add("move");

    black.innerText = blackMove ? blackMove.san : "";

    row.appendChild(number);

    row.appendChild(white);

    row.appendChild(black);

    moveHistoryElement.appendChild(row);
  }

  if (movesCountElement) {
    movesCountElement.innerText = `${moveHistory.length} ${
      moveHistory.length === 1 ? "move" : "moves"
    }`;
  }

  moveHistoryElement.scrollTop = moveHistoryElement.scrollHeight;
}

// =====================================================
// FORMAT TIMER
// =====================================================

function formatTime(milliseconds) {
  milliseconds = Math.max(0, milliseconds);

  const totalSeconds = Math.ceil(milliseconds / 1000);

  const minutes = Math.floor(totalSeconds / 60);

  const seconds = totalSeconds % 60;

  return (
    String(minutes).padStart(2, "0") + ":" + String(seconds).padStart(2, "0")
  );
}

// =====================================================
// RENDER TIMERS
// =====================================================

function renderTimers() {
  if (!whiteTimerElement || !blackTimerElement) {
    return;
  }

  let displayedWhite = whiteTime;

  let displayedBlack = blackTime;

  /*
    Smooth countdown between
    server updates.
    */

  if (activeColor && timerLastSync && gameStarted && !gameOver) {
    const elapsed = Date.now() - timerLastSync;

    if (activeColor === "w") {
      displayedWhite = Math.max(0, whiteTime - elapsed);
    }

    if (activeColor === "b") {
      displayedBlack = Math.max(0, blackTime - elapsed);
    }
  }

  whiteTimerElement.innerText = formatTime(displayedWhite);

  blackTimerElement.innerText = formatTime(displayedBlack);

  // -----------------------------------------------
  // ACTIVE PLAYER
  // -----------------------------------------------

  if (whiteTimerCard) {
    whiteTimerCard.classList.toggle(
      "active",

      activeColor === "w" && !gameOver,
    );
  }

  if (blackTimerCard) {
    blackTimerCard.classList.toggle(
      "active",

      activeColor === "b" && !gameOver,
    );
  }

  // -----------------------------------------------
  // RESET COLORS
  // -----------------------------------------------

  whiteTimerElement.classList.remove("warning", "danger");

  blackTimerElement.classList.remove("warning", "danger");

  // -----------------------------------------------
  // WHITE WARNING
  // -----------------------------------------------

  if (displayedWhite <= 60000 && displayedWhite > 10000) {
    whiteTimerElement.classList.add("warning");
  }

  // -----------------------------------------------
  // BLACK WARNING
  // -----------------------------------------------

  if (displayedBlack <= 60000 && displayedBlack > 10000) {
    blackTimerElement.classList.add("warning");
  }

  // -----------------------------------------------
  // WHITE DANGER
  // -----------------------------------------------

  if (displayedWhite <= 10000) {
    whiteTimerElement.classList.add("danger");
  }

  // -----------------------------------------------
  // BLACK DANGER
  // -----------------------------------------------

  if (displayedBlack <= 10000) {
    blackTimerElement.classList.add("danger");
  }
}

// =====================================================
// LOCAL TIMER REFRESH
// =====================================================

setInterval(() => {
  renderTimers();
}, 250);

// =====================================================
// GAME STATUS ALERT
// =====================================================

function handleGameStatus(gameState) {
  if (!gameState || !gameState.status) {
    return;
  }

  const alertKey = `${gameState.status}-${gameState.winner || ""}`;

  if (lastAlertKey === alertKey) {
    return;
  }

  // -----------------------------------------------
  // CHECKMATE
  // -----------------------------------------------

  if (gameState.status === "checkmate") {
    lastAlertKey = alertKey;

    const winner = gameState.winner === "w" ? "White" : "Black";

    setTimeout(() => {
      alert(`Checkmate! ${winner} wins.`);
    }, 100);
  }

  // -----------------------------------------------
  // DRAW
  // -----------------------------------------------
  else if (gameState.status === "draw") {
    lastAlertKey = alertKey;

    setTimeout(() => {
      alert("Game drawn.");
    }, 100);
  }

  // -----------------------------------------------
  // STALEMATE
  // -----------------------------------------------
  else if (gameState.status === "stalemate") {
    lastAlertKey = alertKey;

    setTimeout(() => {
      alert("Stalemate. The game is drawn.");
    }, 100);
  }

  // -----------------------------------------------
  // TIMEOUT
  // -----------------------------------------------
  else if (gameState.status === "timeout") {
    lastAlertKey = alertKey;

    setTimeout(() => {
      if (gameState.winner === playerRole) {
        alert("Time out! You win.");
      } else {
        alert("Time out! Opponent wins.");
      }
    }, 100);
  }

  // -----------------------------------------------
  // RESIGNED
  // -----------------------------------------------
  else if (gameState.status === "resigned") {
    lastAlertKey = alertKey;

    setTimeout(() => {
      if (gameState.winner === playerRole) {
        alert("You win! Opponent resigned.");
      } else {
        alert("You resigned. Opponent wins.");
      }
    }, 100);
  }
}

// =====================================================
// GAME OVER MESSAGE
// =====================================================

function handleGameOverMessage(data) {
  if (!data) {
    return;
  }

  const key = `${data.status || "gameOver"}-${data.winner || ""}`;

  if (lastAlertKey === key) {
    return;
  }

  lastAlertKey = key;

  let message = "Game Over";

  // -----------------------------------------------
  // TIMEOUT
  // -----------------------------------------------

  if (data.status === "timeout") {
    if (data.winner === playerRole) {
      message = "Time out! You win.";
    } else {
      message = "Time out! Opponent wins.";
    }
  }

  // -----------------------------------------------
  // RESIGN
  // -----------------------------------------------
  else if (data.status === "resigned") {
    if (data.winner === playerRole) {
      message = "You win! Opponent resigned.";
    } else {
      message = "You resigned. Opponent wins.";
    }
  }

  // -----------------------------------------------
  // CHECKMATE
  // -----------------------------------------------
  else if (data.status === "checkmate") {
    message = `Checkmate! ${data.winner === "w" ? "White" : "Black"} wins.`;
  }

  setTimeout(() => {
    alert(message);
  }, 100);
}

// =====================================================
// COPY GAME LINK
// =====================================================

if (copyLinkButton) {
  copyLinkButton.addEventListener("click", async () => {
    const gameLink = window.location.href;

    try {
      await navigator.clipboard.writeText(gameLink);

      const originalText = copyLinkButton.innerText;

      copyLinkButton.innerText = "Copied!";

      setTimeout(() => {
        copyLinkButton.innerText = originalText;
      }, 1500);
    } catch (error) {
      console.error("Copy failed:", error);

      alert(gameLink);
    }
  });
}

// =====================================================
// NEW GAME
// =====================================================

if (newGameButton) {
  newGameButton.addEventListener("click", () => {
    const newRoom = Math.random().toString(36).substring(2, 8).toUpperCase();

    window.location.href = `${window.location.pathname}?room=${newRoom}`;
  });
}

// =====================================================
// RESIGN
// =====================================================

if (resignButton) {
  resignButton.addEventListener("click", () => {
    // -----------------------------------------
    // SPECTATOR
    // -----------------------------------------

    if (!playerRole) {
      alert("Spectators cannot resign.");

      return;
    }

    // -----------------------------------------
    // GAME ALREADY OVER
    // -----------------------------------------

    if (gameOver) {
      return;
    }

    // -----------------------------------------
    // GAME NOT STARTED
    // -----------------------------------------

    if (!gameStarted) {
      alert("The game has not started yet.");

      return;
    }

    // -----------------------------------------
    // CONFIRM
    // -----------------------------------------

    const confirmed = confirm("Are you sure you want to resign?");

    if (!confirmed) {
      return;
    }

    // -----------------------------------------
    // SEND TO SERVER
    // -----------------------------------------

    socket.emit("resign", {
      roomId,
    });
  });
}

// =====================================================
// START APPLICATION
// =====================================================

createTimerUI();

initializeGame();
