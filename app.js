const express = require("express");
const socket = require("socket.io");
const http = require("http");
const {Chess} = require("chess.js");
const path = require("path");
const { log } = require("console");


const app = express(); // do a part of routing, middleware and all..

const server = http.createServer(app);

const io = socket(server);

const chess = new Chess();//It includes all the possible rules of chess...

let players = {};
let currentPlayer = "W";

app.set("view engine","ejs");//we can use ejs which is very similar to html 
app.use(express.static(path.join(__dirname,"public")));//we use the static files like images, videos, fonts and all..

app.get("/",(req,res) => {
    res.render("index",{title :"Chess Game"});
});


io.on("connection", function(uniquesocket){
    console.log("Socket is connected");
    if(!players.white){
        players.white = uniquesocket.id;
        uniquesocket.emit("playerRole","w");
    }
    else if(!players.black){
        players.black = uniquesocket.id;
        uniquesocket.emit("playerRole","b");
    }
    else{
        uniquesocket.emit("spectatorRole");
    }

    uniquesocket.on("disconnect", function(){
        if(uniquesocket.id == players.white){
            delete players.white;
        }
        else if(uniquesocket.id == players.black){
            delete players.black;
        }
    });

    uniquesocket.on("move",(move)=>{
        try{
            if(chess.turn == 'w' && uniquesocket.id !== players.white) return;
            if(chess.turn == 'b' && uniquesocket.id !== players.black) return;

            const result = chess.move(move);
            if(result){
                currentPlayer = chess.turn();
                io.emit("move",move);
                io.emit("boardState",chess.fen());
            }
            else{
                console.log("Invalid move : ",move);
                uniquesocket.emit("invalid move : ",move);
            }
        }
        catch(err){
            console.log(err);
            console.log("Invalid move :", move);
        }
    })
});//when any user connects with our server, so above function gives a unique info to an server


server.listen(3000, function(){
    console.log("Server started");
});