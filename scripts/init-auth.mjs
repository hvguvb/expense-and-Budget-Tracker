import { readFile, appendFile, copyFile } from "node:fs/promises";
import { URL } from "node:url";
import { constants } from "node:fs";
import { randomBytes } from "node:crypto";
const path = new URL("../backend/.env", import.meta.url);
try {
  await copyFile(
    new URL("../backend/.env.example", import.meta.url),
    path,
    constants.COPYFILE_EXCL,
  );
} catch (e) {
  if (e.code !== "EEXIST") throw e;
}
const settings = await readFile(path, "utf8");
if (!/^AUTH_SECRET=/m.test(settings)) {
  await appendFile(
    path,
    "\nAUTH_SECRET=" + randomBytes(32).toString("hex") + "\n",
  );
}
