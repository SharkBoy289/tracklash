import { createInterface } from "node:readline";
import { hashPassword, MIN_PASSWORD_LENGTH } from "../apps/server/src/password.ts";

/** Prints only the hash, so it can be copied or piped. Everything else goes to the error output, and the password goes nowhere. */
const say = (text: string) => process.stderr.write(text);
const { stdin } = process;

function fail(text: string): never {
  say(`${text}\n`);
  process.exit(1);
}

/** Reads one line without showing it. */
function readHidden(question: string): Promise<string> {
  say(question);
  return new Promise((resolve) => {
    let text = "";
    stdin.setRawMode(true).setEncoding("utf8").resume();
    const onData = (chunk: string) => {
      for (const key of chunk) {
        if (key === "\r" || key === "\n") {
          stdin.off("data", onData).setRawMode(false).pause();
          say("\n");
          return resolve(text);
        }
        if (key === "\u0003" || key === "\u0004") {
          stdin.setRawMode(false);
          fail("\nStopped.");
        }
        if (key === "\u007f" || key === "\b") text = [...text].slice(0, -1).join("");
        else if (key >= " ") text += key;
      }
    };
    stdin.on("data", onData);
  });
}
async function readPiped(): Promise<string> {
  for await (const line of createInterface({ input: stdin })) return line;
  return "";
}

const password = stdin.isTTY ? await readHidden(`Host password (${MIN_PASSWORD_LENGTH} characters or more, nothing shows while you type): `) : await readPiped();
if ([...password].length < MIN_PASSWORD_LENGTH) fail(`That's too short. Use ${MIN_PASSWORD_LENGTH} characters or more; a few random words work well.`);
if (password.length > 200) fail("That's too long. Use 200 characters or fewer.");
if (stdin.isTTY && password !== (await readHidden("Again: "))) fail("Those two are different. Nothing was made.");
console.log(await hashPassword(password));
