const socket = io();
const term = new Terminal();

term.open(document.getElementById("terminal"));
term.write("Web Terminal Ready\r\n");

term.onData((data) => {
  socket.emit("input", data);
});

socket.on("output", (data) => {
  term.write(data);
});