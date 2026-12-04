import { randomBytes, scryptSync } from "node:crypto";
import { Writable } from "node:stream";
import { createInterface } from "node:readline/promises";

if (!process.stdin.isTTY || !process.stdout.isTTY)
  throw new Error(
    "Run the reviewer verifier in a private interactive terminal.",
  );

const output = new Writable({
  write(_chunk, _encoding, done) {
    done();
  },
});
const reader = createInterface({
  input: process.stdin,
  output,
  terminal: true,
});
process.stdout.write("Reviewer passphrase (hidden): ");
const passphrase = await reader.question("");
reader.close();
process.stdout.write("\n");
if (passphrase.length < 16 || passphrase.length > 200)
  throw new Error("Use a passphrase between 16 and 200 characters.");
const salt = randomBytes(16);
const verifier = scryptSync(passphrase, salt, 64);
console.log(`scrypt$${salt.toString("hex")}$${verifier.toString("hex")}`);
