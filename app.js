const socket = io();
const $ = (id) => document.getElementById(id);
let myName = "";
let currentRoom = "";
let isLeaving = false;

function showHome(error = "") {
  $("chat").classList.add("hidden");
  $("home").classList.remove("hidden");
  $("homeError").textContent = error;
  currentRoom = "";
}
function showChat(roomId, history) {
  currentRoom = roomId;
  $("home").classList.add("hidden");
  $("chat").classList.remove("hidden");
  $("inviteUrl").textContent = `${location.origin}/?room=${encodeURIComponent(roomId)}`;
  $("messages").replaceChildren();
  history.forEach(addMessage);
  $("messageInput").focus();
}
function addMessage(message) {
  const row = document.createElement("div");
  if (message.system) {
    row.className = "system";
    row.textContent = message.text;
  } else {
    row.className = "msg" + (message.name === myName ? " mine" : "");
    const meta = document.createElement("div");
    meta.className = "meta";
    const time = message.time ? new Date(message.time).toLocaleTimeString("ja-JP", {hour:"2-digit",minute:"2-digit"}) : "";
    meta.textContent = `${message.name} · ${time}`;
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.textContent = message.text;
    row.append(meta, bubble);
  }
  $("messages").append(row);
  $("messages").scrollTop = $("messages").scrollHeight;
}
function setBusy(button, busy) { button.disabled = busy; button.style.opacity = busy ? ".6" : "1"; }

$("createBtn").addEventListener("click", () => {
  const name = $("homeName").value.trim() || "名無し";
  const password = $("homePassword").value;
  $("homeError").textContent = "";
  setBusy($("createBtn"), true);
  socket.emit("createRoom", {name, password}, (result) => {
    setBusy($("createBtn"), false);
    if (!result?.ok) return $("homeError").textContent = result?.error || "作成に失敗しました。";
    myName = name;
    history.replaceState({}, "", `/?room=${encodeURIComponent(result.roomId)}`);
    showChat(result.roomId, result.messages || []);
    $("online").textContent = `● ${result.users?.length || 1}人`;
  });
});
function joinRoom() {
  const params = new URLSearchParams(location.search);
  const roomId = $("roomId").value.trim() || params.get("room") || "";
  const name = $("homeName").value.trim() || "名無し";
  const password = $("homePassword").value;
  $("homeError").textContent = "";
  setBusy($("joinBtn"), true);
  socket.emit("joinRoom", {roomId, name, password}, (result) => {
    setBusy($("joinBtn"), false);
    if (!result?.ok) return $("homeError").textContent = result?.error || "入室できませんでした。";
    myName = name;
    history.replaceState({}, "", `/?room=${encodeURIComponent(roomId)}`);
    showChat(roomId, result.messages || []);
    $("online").textContent = `● ${result.users?.length || 1}人`;
  });
}
$("joinBtn").addEventListener("click", joinRoom);
$("roomId").value = new URLSearchParams(location.search).get("room") || "";

$("sendForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = $("messageInput");
  const text = input.value.trim();
  if (!text || !currentRoom) return;
  socket.emit("sendMessage", text);
  input.value = "";
  input.focus();
});
$("copyBtn").addEventListener("click", async () => {
  const url = $("inviteUrl").textContent;
  try {
    await navigator.clipboard.writeText(url);
    $("copyBtn").textContent = "コピー済み";
    setTimeout(() => $("copyBtn").textContent = "コピー", 1500);
  } catch {
    $("copyBtn").textContent = "URLを選択してコピー";
  }
});
$("leaveBtn").addEventListener("click", () => {
  if (!currentRoom || isLeaving) return;
  isLeaving = true;
  socket.emit("leaveRoom", () => {
    socket.disconnect();
    currentRoom = "";
    history.replaceState({}, "", "/");
    showHome("退室しました。最後の参加者だった場合、部屋と履歴は削除されています。");
    socket.connect();
    isLeaving = false;
  });
});
socket.on("message", addMessage);
socket.on("systemMessage", (item) => addMessage({system:true, text:item.text}));
socket.on("presence", ({count}) => $("online").textContent = `● ${count}人`);
socket.on("connect_error", () => $("homeError").textContent = "サーバーに接続できません。時間をおいて再試行してください。");

// A direct visit to an invite URL fills the room ID; the user enters the shared password.
if ($("roomId").value) $("homePassword").focus();
