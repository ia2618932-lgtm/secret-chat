const express = require("express");
const http = require("http");
const crypto = require("crypto");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;

// Rooms and messages exist only in server memory.
// A room is destroyed as soon as its last connected participant leaves.
const rooms = new Map();

app.use(express.static("public"));
app.get("/health", (_req, res) => res.json({ ok: true }));

function makeRoomId() {
  return crypto.randomBytes(9).toString("base64url");
}
function hashPassword(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
}
async function passwordMatches(password, room) {
  const candidate = await hashPassword(password, room.salt);
  return candidate.length === room.passwordHash.length &&
    crypto.timingSafeEqual(candidate, room.passwordHash);
}
function cleanText(value, max) {
  return String(value ?? "").trim().slice(0, max);
}
function leaveCurrentRoom(socket) {
  const roomId = socket.data.roomId;
  if (!roomId) return;
  const room = rooms.get(roomId);
  socket.data.roomId = null;
  socket.leave(roomId);
  if (!room) return;
  room.users.delete(socket.id);
  io.to(roomId).emit("presence", { count: room.users.size });
  if (room.users.size === 0) {
    rooms.delete(roomId);
  }
}

io.on("connection", (socket) => {
  socket.on("createRoom", async ({ password, name }, callback = () => {}) => {
    try {
      if (socket.data.roomId) leaveCurrentRoom(socket);
      const pass = cleanText(password, 128);
      const nickname = cleanText(name, 24) || "名無し";
      if (pass.length < 4) return callback({ ok: false, error: "パスワードは4文字以上にしてください。" });

      let id;
      do { id = makeRoomId(); } while (rooms.has(id));
      const salt = crypto.randomBytes(16);
      const passwordHash = await hashPassword(pass, salt);
      const room = { salt, passwordHash, users: new Map(), messages: [] };
      rooms.set(id, room);

      room.users.set(socket.id, nickname);
      socket.data.roomId = id;
      socket.data.name = nickname;
      socket.join(id);
      callback({ ok: true, roomId: id, messages: [], users: [...room.users.values()] });
      io.to(id).emit("presence", { count: room.users.size });
    } catch {
      callback({ ok: false, error: "部屋を作成できませんでした。もう一度お試しください。" });
    }
  });

  socket.on("joinRoom", async ({ roomId, password, name }, callback = () => {}) => {
    try {
      if (socket.data.roomId) leaveCurrentRoom(socket);
      const id = cleanText(roomId, 40);
      const room = rooms.get(id);
      if (!room) return callback({ ok: false, error: "部屋が存在しないか、すでに削除されています。" });
      const pass = cleanText(password, 128);
      if (!(await passwordMatches(pass, room))) {
        return callback({ ok: false, error: "パスワードが違います。" });
      }
      const nickname = cleanText(name, 24) || "名無し";
      room.users.set(socket.id, nickname);
      socket.data.roomId = id;
      socket.data.name = nickname;
      socket.join(id);
      callback({
        ok: true,
        roomId: id,
        messages: room.messages,
        users: [...room.users.values()]
      });
      io.to(id).emit("presence", { count: room.users.size });
      io.to(id).emit("systemMessage", { text: `${nickname} が入室しました` });
    } catch {
      callback({ ok: false, error: "入室できませんでした。もう一度お試しください。" });
    }
  });

  socket.on("sendMessage", (value) => {
    const roomId = socket.data.roomId;
    const room = roomId && rooms.get(roomId);
    if (!room) return;
    const text = cleanText(value, 1000);
    if (!text) return;
    const message = {
      id: crypto.randomUUID(),
      name: socket.data.name || "名無し",
      text,
      time: new Date().toISOString()
    };
    room.messages.push(message);
    // Keep memory bounded while the room is active.
    if (room.messages.length > 500) room.messages.shift();
    io.to(roomId).emit("message", message);
  });

  socket.on("leaveRoom", (callback = () => {}) => {
    leaveCurrentRoom(socket);
    callback({ ok: true });
  });

  socket.on("disconnect", () => leaveCurrentRoom(socket));
});

server.listen(PORT, () => {
  console.log(`Secret chat is running on http://localhost:${PORT}`);
});
