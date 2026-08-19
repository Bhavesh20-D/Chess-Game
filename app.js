require("dotenv").config();
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const { Chess } = require("chess.js");
const path = require("path");

// =====================================================
// EXPRESS + SOCKET.IO
// =====================================================

const app = express();

const server = http.createServer(app);

const io = new Server(server);

// =====================================================
// EXPRESS SETUP
// =====================================================

app.set("view engine", "ejs");

app.set("views", path.join(__dirname, "views"));

app.use(express.static(path.join(__dirname, "public")));

// =====================================================
// HOME
// =====================================================

app.get("/", (req, res) => {
  res.render("index", {
    title: "Real-Time Chess",
  });
});

// =====================================================
// ROOMS
// =====================================================

const rooms = new Map();

// =====================================================
// TIMER CONFIGURATION
// =====================================================

// 10 minutes per player
const INITIAL_TIME = 10 * 60 * 1000;

// Check timers every 250 milliseconds
const TIMER_INTERVAL = 250;

// =====================================================
// CHESS.JS COMPATIBILITY HELPERS
// =====================================================

function isCheckmate(chess) {
  if (typeof chess.isCheckmate === "function") {
    return chess.isCheckmate();
  }

  if (typeof chess.in_checkmate === "function") {
    return chess.in_checkmate();
  }

  return false;
}

function isStalemate(chess) {
  if (typeof chess.isStalemate === "function") {
    return chess.isStalemate();
  }

  if (typeof chess.in_stalemate === "function") {
    return chess.in_stalemate();
  }

  return false;
}

function isDraw(chess) {
  if (typeof chess.isDraw === "function") {
    return chess.isDraw();
  }

  if (typeof chess.in_draw === "function") {
    return chess.in_draw();
  }

  return false;
}

function isGameOver(chess) {
  if (typeof chess.isGameOver === "function") {
    return chess.isGameOver();
  }

  if (typeof chess.game_over === "function") {
    return chess.game_over();
  }

  return isCheckmate(chess) || isStalemate(chess) || isDraw(chess);
}

function isInCheck(chess) {
  if (typeof chess.isCheck === "function") {
    return chess.isCheck();
  }

  if (typeof chess.in_check === "function") {
    return chess.in_check();
  }

  return false;
}

// =====================================================
// CREATE ROOM
// =====================================================

function createRoom(roomId) {
  const room = {
    // ---------------------------------------------
    // ROOM ID
    // ---------------------------------------------

    roomId,

    // ---------------------------------------------
    // CHESS INSTANCE
    // ---------------------------------------------

    chess: new Chess(),

    // ---------------------------------------------
    // CURRENT SOCKET CONNECTIONS
    // ---------------------------------------------

    players: {
      w: null,

      b: null,
    },

    // ---------------------------------------------
    // PERMANENT PLAYER IDENTITIES
    // ---------------------------------------------

    /*
        playerIds are NOT removed on disconnect.

        This allows the same player to reconnect
        and get the same color.
        */

    playerIds: {
      w: null,

      b: null,
    },

    // ---------------------------------------------
    // MOVE HISTORY
    // ---------------------------------------------

    moveHistory: [],

    // ---------------------------------------------
    // GAME STATE
    // ---------------------------------------------

    gameOver: false,

    result: null,

    // ---------------------------------------------
    // TIMER
    // ---------------------------------------------

    whiteTime: INITIAL_TIME,

    blackTime: INITIAL_TIME,

    /*
        This is the timestamp at which the
        currently active player's clock started.

        null = timer paused.
        */

    lastTimerUpdate: null,
  };

  rooms.set(roomId, room);

  console.log(`Created room: ${roomId}`);

  return room;
}

// =====================================================
// GET ROOM
// =====================================================

function getRoom(roomId) {
  if (!rooms.has(roomId)) {
    return createRoom(roomId);
  }

  return rooms.get(roomId);
}

// =====================================================
// PLAYER STATUS
// =====================================================

function getPlayersStatus(room) {
  return {
    // Seat occupied
    white: room.playerIds.w !== null,

    black: room.playerIds.b !== null,

    // Socket currently connected
    whiteConnected: room.players.w !== null,

    blackConnected: room.players.b !== null,
  };
}

// =====================================================
// GAME STATUS
// =====================================================

function getGameStatus(room) {
  const chess = room.chess;

  // =================================================
  // TIMEOUT
  // =================================================

  if (room.result && room.result.status === "timeout") {
    return {
      status: "timeout",

      winner: room.result.winner,
    };
  }

  // =================================================
  // RESIGNATION
  // =================================================

  if (room.result && room.result.status === "resigned") {
    return {
      status: "resigned",

      winner: room.result.winner,
    };
  }

  // =================================================
  // CHECKMATE
  // =================================================

  if (isCheckmate(chess)) {
    return {
      status: "checkmate",

      /*
            chess.turn() is the player
            who is checkmated.

            Therefore the opposite color wins.
            */

      winner: chess.turn() === "w" ? "b" : "w",
    };
  }

  // =================================================
  // STALEMATE
  // =================================================

  if (isStalemate(chess)) {
    return {
      status: "stalemate",

      winner: null,
    };
  }

  // =================================================
  // DRAW
  // =================================================

  if (isDraw(chess)) {
    return {
      status: "draw",

      winner: null,
    };
  }

  // =================================================
  // GENERIC GAME OVER
  // =================================================

  if (room.gameOver) {
    return {
      status: "gameOver",

      winner: null,
    };
  }

  // =================================================
  // BOTH PLAYERS CONNECTED
  // =================================================

  if (room.players.w && room.players.b) {
    return {
      status: "playing",

      winner: null,
    };
  }

  // =================================================
  // WAITING
  // =================================================

  return {
    status: "waiting",

    winner: null,
  };
}

// =====================================================
// UPDATE TIMER
// =====================================================

/*
This function permanently applies the elapsed time
to the currently active player's clock.

IMPORTANT:

It does NOT start the timer.

It only calculates time that has already elapsed.
*/

function updateTimer(room) {
  if (!room.lastTimerUpdate) {
    return;
  }

  // Timer only runs when both players are connected.
  if (!room.players.w || !room.players.b) {
    return;
  }

  // Never update a finished game.
  if (room.gameOver) {
    return;
  }

  const now = Date.now();

  const elapsed = now - room.lastTimerUpdate;

  if (elapsed <= 0) {
    return;
  }

  // -----------------------------------------------
  // WHITE TURN
  // -----------------------------------------------

  if (room.chess.turn() === "w") {
    room.whiteTime = Math.max(0, room.whiteTime - elapsed);
  }

  // -----------------------------------------------
  // BLACK TURN
  // -----------------------------------------------
  else {
    room.blackTime = Math.max(0, room.blackTime - elapsed);
  }

  // Start measuring from now.
  room.lastTimerUpdate = now;
}

// =====================================================
// GET TIMER STATE
// =====================================================

function getTimerState(room) {
  /*
    Do not mutate the room here.

    We calculate a temporary display value
    using elapsed time.
    */

  let whiteTime = room.whiteTime;

  let blackTime = room.blackTime;

  // -----------------------------------------------
  // ACTIVE TIMER
  // -----------------------------------------------

  if (
    room.lastTimerUpdate &&
    room.players.w &&
    room.players.b &&
    !room.gameOver
  ) {
    const elapsed = Date.now() - room.lastTimerUpdate;

    if (room.chess.turn() === "w") {
      whiteTime = Math.max(0, whiteTime - elapsed);
    } else {
      blackTime = Math.max(0, blackTime - elapsed);
    }
  }

  return {
    whiteTime,

    blackTime,

    activeColor: room.gameOver
      ? null
      : room.players.w && room.players.b
        ? room.chess.turn()
        : null,
  };
}

// =====================================================
// SEND TIMER STATE
// =====================================================

function sendTimerState(roomId) {
  const room = rooms.get(roomId);

  if (!room) {
    return;
  }

  io.to(roomId).emit("timerUpdate", getTimerState(room));
}

// =====================================================
// START / RESUME TIMER
// =====================================================

function startTimer(room) {
  if (room.gameOver) {
    return;
  }

  if (!room.players.w || !room.players.b) {
    return;
  }

  /*
    If timer is already running,
    do nothing.

    This prevents accidental resets.
    */

  if (room.lastTimerUpdate) {
    return;
  }

  room.lastTimerUpdate = Date.now();

  console.log(`Timer started/resumed in room ${room.roomId}`);
}

// =====================================================
// PAUSE TIMER
// =====================================================

function pauseTimer(room) {
  if (!room.lastTimerUpdate) {
    return;
  }

  /*
    First save the elapsed time.
    */

  updateTimer(room);

  /*
    Then pause.
    */

  room.lastTimerUpdate = null;

  console.log(`Timer paused in room ${room.roomId}`);
}

// =====================================================
// CHECK TIMEOUT
// =====================================================

function checkTimeout(roomId) {
  const room = rooms.get(roomId);

  if (!room) {
    return;
  }

  if (room.gameOver) {
    return;
  }

  if (!room.players.w || !room.players.b) {
    return;
  }

  if (!room.lastTimerUpdate) {
    return;
  }

  /*
    Apply actual elapsed time first.
    */

  updateTimer(room);

  // =================================================
  // WHITE TIMEOUT
  // =================================================

  if (room.whiteTime <= 0) {
    room.whiteTime = 0;

    room.gameOver = true;

    room.lastTimerUpdate = null;

    room.result = {
      status: "timeout",

      winner: "b",
    };

    io.to(roomId).emit("gameOver", {
      status: "timeout",

      winner: "b",
    });

    sendRoomState(roomId);

    console.log(`White timed out in room ${roomId}`);

    return;
  }

  // =================================================
  // BLACK TIMEOUT
  // =================================================

  if (room.blackTime <= 0) {
    room.blackTime = 0;

    room.gameOver = true;

    room.lastTimerUpdate = null;

    room.result = {
      status: "timeout",

      winner: "w",
    };

    io.to(roomId).emit("gameOver", {
      status: "timeout",

      winner: "w",
    });

    sendRoomState(roomId);

    console.log(`Black timed out in room ${roomId}`);
  }
}

// =====================================================
// SEND COMPLETE ROOM STATE
// =====================================================

function sendRoomState(roomId) {
  const room = rooms.get(roomId);

  if (!room) {
    return;
  }

  const status = getGameStatus(room);

  const gameState = {
    roomId,

    fen: room.chess.fen(),

    turn: room.chess.turn(),

    moves: room.moveHistory,

    status: status.status,

    winner: status.winner,

    inCheck: isInCheck(room.chess),

    checkmate: isCheckmate(room.chess),

    stalemate: isStalemate(room.chess),

    draw: isDraw(room.chess),
  };

  io.to(roomId).emit("gameState", gameState);

  io.to(roomId).emit("playersUpdate", getPlayersStatus(room));

  sendTimerState(roomId);
}

// =====================================================
// START GAME
// =====================================================

function checkGameStart(roomId) {
  const room = rooms.get(roomId);

  if (!room) {
    return;
  }

  /*
    A game only starts when both
    players are connected.
    */

  if (room.players.w && room.players.b && !room.gameOver) {
    startTimer(room);

    io.to(roomId).emit("gameStarted");

    sendRoomState(roomId);

    console.log(`Game started/resumed in room ${roomId}`);
  }
}

// =====================================================
// SOCKET CONNECTION
// =====================================================

io.on("connection", (socket) => {
  console.log("Socket connected:", socket.id);

  // =================================================
  // JOIN GAME
  // =================================================

  socket.on("joinGame", (data) => {
    let roomId;

    let playerId;

    // =========================================
    // STRING FORMAT
    // =========================================

    if (typeof data === "string") {
      roomId = data.trim().toUpperCase();

      playerId = socket.id;
    }

    // =========================================
    // OBJECT FORMAT
    // =========================================
    else {
      roomId = data && data.roomId ? data.roomId.trim().toUpperCase() : null;

      playerId = data && data.playerId ? data.playerId : socket.id;
    }

    // =========================================
    // VALIDATE
    // =========================================

    if (!roomId) {
      socket.emit("errorMessage", "Room ID is required.");

      return;
    }

    // =========================================
    // GET ROOM
    // =========================================

    const room = getRoom(roomId);

    // =========================================
    // JOIN SOCKET.IO ROOM
    // =========================================

    socket.join(roomId);

    socket.roomId = roomId;

    socket.playerId = playerId;

    let role = null;

    // =========================================
    // EXISTING WHITE PLAYER
    // =========================================

    if (room.playerIds.w === playerId) {
      room.players.w = socket.id;

      role = "w";
    }

    // =========================================
    // EXISTING BLACK PLAYER
    // =========================================
    else if (room.playerIds.b === playerId) {
      room.players.b = socket.id;

      role = "b";
    }

    // =========================================
    // NEW WHITE PLAYER
    // =========================================
    else if (!room.playerIds.w) {
      room.playerIds.w = playerId;

      room.players.w = socket.id;

      role = "w";
    }

    // =========================================
    // NEW BLACK PLAYER
    // =========================================
    else if (!room.playerIds.b) {
      room.playerIds.b = playerId;

      room.players.b = socket.id;

      role = "b";
    }

    // =========================================
    // SPECTATOR
    // =========================================
    else {
      role = null;
    }

    // =========================================
    // ROOM INFO
    // =========================================

    socket.emit("roomInfo", {
      roomId,
    });

    // =========================================
    // ROLE
    // =========================================

    if (role) {
      socket.emit("playerRole", role);
    } else {
      socket.emit("spectatorRole");
    }

    // =========================================
    // PLAYER STATUS
    // =========================================

    io.to(roomId).emit("playersUpdate", getPlayersStatus(room));

    // =========================================
    // GAME STATE
    // =========================================

    sendRoomState(roomId);

    // =========================================
    // START / RESUME
    // =========================================

    checkGameStart(roomId);

    console.log(`Player joined room ${roomId}`, {
      playerId,

      role,

      players: room.players,

      playerIds: room.playerIds,
    });
  });

  // =================================================
  // MOVE
  // =================================================

  socket.on("move", (data) => {
    try {
      // =====================================
      // VALIDATE DATA
      // =====================================

      if (!data || !data.roomId || !data.move) {
        socket.emit("invalidMove", "Invalid move data.");

        return;
      }

      const roomId = data.roomId.trim().toUpperCase();

      const room = rooms.get(roomId);

      if (!room) {
        socket.emit("invalidMove", "Room does not exist.");

        return;
      }

      // =====================================
      // FIND PLAYER ROLE
      // =====================================

      let role = null;

      if (room.players.w === socket.id) {
        role = "w";
      } else if (room.players.b === socket.id) {
        role = "b";
      }

      // =====================================
      // PLAYER VALIDATION
      // =====================================

      if (!role) {
        socket.emit("invalidMove", "You are not a player in this game.");

        return;
      }

      // =====================================
      // GAME OVER
      // =====================================

      if (room.gameOver) {
        socket.emit("invalidMove", "Game is already over.");

        return;
      }

      // =====================================
      // BOTH PLAYERS
      // =====================================

      if (!room.players.w || !room.players.b) {
        socket.emit("invalidMove", "Waiting for opponent.");

        return;
      }

      // =====================================
      // TURN
      // =====================================

      if (room.chess.turn() !== role) {
        socket.emit("invalidMove", "It is not your turn.");

        return;
      }

      // =====================================
      // UPDATE TIMER
      // =====================================

      updateTimer(room);

      // =====================================
      // CHECK TIMEOUT BEFORE MOVE
      // =====================================

      if (role === "w" && room.whiteTime <= 0) {
        checkTimeout(roomId);

        return;
      }

      if (role === "b" && room.blackTime <= 0) {
        checkTimeout(roomId);

        return;
      }

      // =====================================
      // MAKE CHESS MOVE
      // =====================================

      let result;

      try {
        result = room.chess.move(data.move);
      } catch (error) {
        console.log("Chess.js rejected move:", error.message);

        socket.emit("invalidMove", "Invalid chess move.");

        /*
                        Timer timestamp was already
                        updated by updateTimer().
                        */

        room.lastTimerUpdate = Date.now();

        return;
      }

      // =====================================
      // INVALID MOVE
      // =====================================

      if (!result) {
        socket.emit("invalidMove", "Invalid chess move.");

        /*
                        The turn did not change,
                        therefore continue the same
                        player's timer.
                        */

        room.lastTimerUpdate = Date.now();

        return;
      }

      // =====================================
      // SAVE MOVE
      // =====================================

      room.moveHistory.push({
        color: result.color,

        from: result.from,

        to: result.to,

        san: result.san,

        piece: result.piece,

        captured: result.captured || null,

        promotion: result.promotion || null,
      });

      // =====================================
      // CHECK GAME OVER
      // =====================================

      if (isGameOver(room.chess)) {
        room.gameOver = true;

        room.lastTimerUpdate = null;
      } else {
        /*
                        Turn changed.

                        Start timing the new
                        active player.
                        */

        room.lastTimerUpdate = Date.now();
      }

      // =====================================
      // SEND COMPLETE STATE
      // =====================================

      sendRoomState(roomId);

      // =====================================
      // LOG
      // =====================================

      console.log(`Move in ${roomId}:`, result.san);

      if (isInCheck(room.chess)) {
        console.log(`CHECK in room ${roomId}`);
      }

      if (isCheckmate(room.chess)) {
        console.log(`CHECKMATE in room ${roomId}`);
      }

      if (isStalemate(room.chess)) {
        console.log(`STALEMATE in room ${roomId}`);
      }

      if (isDraw(room.chess)) {
        console.log(`DRAW in room ${roomId}`);
      }
    } catch (error) {
      console.error("Move error:", error);

      socket.emit("invalidMove", "Invalid move.");
    }
  });

  // =================================================
  // RESIGN
  // =================================================

  socket.on("resign", (data) => {
    if (!data || !data.roomId) {
      return;
    }

    const roomId = data.roomId.trim().toUpperCase();

    const room = rooms.get(roomId);

    if (!room) {
      return;
    }

    // =========================================
    // FIND ROLE
    // =========================================

    let role = null;

    if (room.players.w === socket.id) {
      role = "w";
    } else if (room.players.b === socket.id) {
      role = "b";
    }

    if (!role) {
      return;
    }

    // =========================================
    // GAME OVER
    // =========================================

    if (room.gameOver) {
      return;
    }

    // =========================================
    // UPDATE TIMER BEFORE RESIGN
    // =========================================

    updateTimer(room);

    // =========================================
    // WINNER
    // =========================================

    const winner = role === "w" ? "b" : "w";

    // =========================================
    // END GAME
    // =========================================

    room.gameOver = true;

    room.lastTimerUpdate = null;

    room.result = {
      status: "resigned",

      winner,
    };

    // =========================================
    // SEND GAME OVER
    // =========================================

    io.to(roomId).emit("gameOver", {
      status: "resigned",

      winner,
    });

    sendRoomState(roomId);

    console.log(`Player ${role} resigned in ${roomId}`);
  });

  // =================================================
  // DISCONNECT
  // =================================================

  socket.on("disconnect", () => {
    console.log("Socket disconnected:", socket.id);

    const roomId = socket.roomId;

    if (!roomId) {
      return;
    }

    const room = rooms.get(roomId);

    if (!room) {
      return;
    }

    let role = null;

    // =========================================
    // WHITE DISCONNECTED
    // =========================================

    if (room.players.w === socket.id) {
      /*
                    Save elapsed time before
                    pausing.
                    */

      pauseTimer(room);

      room.players.w = null;

      role = "w";
    }

    // =========================================
    // BLACK DISCONNECTED
    // =========================================
    else if (room.players.b === socket.id) {
      /*
                    Save elapsed time before
                    pausing.
                    */

      pauseTimer(room);

      room.players.b = null;

      role = "b";
    }

    /*
                This socket wasn't the active
                socket anymore.

                This can happen when a player
                reconnects very quickly and
                receives a new socket ID.
                */

    if (!role) {
      return;
    }

    // =========================================
    // TIMER MUST BE PAUSED
    // =========================================

    room.lastTimerUpdate = null;

    // =========================================
    // DO NOT REMOVE playerIds
    // =========================================

    /*
                playerIds preserve the seat.

                Therefore the player can reconnect
                and receive the same color.
                */

    // =========================================
    // OPPONENT DISCONNECTED
    // =========================================

    io.to(roomId).emit("opponentDisconnected", {
      role,

      players: getPlayersStatus(room),
    });

    // =========================================
    // PLAYER STATUS
    // =========================================

    io.to(roomId).emit("playersUpdate", getPlayersStatus(room));

    // =========================================
    // ROOM STATE
    // =========================================

    sendRoomState(roomId);

    console.log(`${role} disconnected from ${roomId}`);
  });
});

// =====================================================
// SERVER-SIDE TIMER LOOP
// =====================================================

/*
IMPORTANT:

The browser is NOT responsible for timeout.

The server checks every active room.

Therefore a user cannot simply modify
JavaScript in DevTools to avoid timeout.
*/

setInterval(() => {
  for (const [roomId, room] of rooms) {
    if (room.players.w && room.players.b && !room.gameOver) {
      // -------------------------------------
      // CHECK TIMEOUT
      // -------------------------------------

      checkTimeout(roomId);

      // -------------------------------------
      // SEND TIMER
      // -------------------------------------

      /*
                Don't send timer after the
                game ended.
                */

      if (!room.gameOver) {
        sendTimerState(roomId);
      }
    }
  }
}, TIMER_INTERVAL);

// =====================================================
// SERVER
// =====================================================

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  console.log(`Chess server running on port ${PORT}`);
});
