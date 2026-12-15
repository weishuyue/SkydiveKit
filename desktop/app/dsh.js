// This private parent pipe only manages the bar, never input or permission grants.
const { Socket } = require("node:net");
const { createInterface } = require("node:readline");

function attach({ quit, show, permissions, configured }) {
  const pipe = new Socket({ fd: 3, readable: true, writable: true });
  pipe.once("error", quit);
  pipe.once("close", quit);
  createInterface({ input: pipe })
    .on("line", (line) => {
      if (line === "quit") quit();
      if (line === "show") show();
    })
    .on("error", quit);
  const state = permissions();
  const ready = ["input", "screen", "mic"]
    .map((key) => Number(state[key] === "ready"))
    .join("");
  pipe.write("ready " + ready + " " + Number(configured) + "\n");
}
module.exports = { attach };
