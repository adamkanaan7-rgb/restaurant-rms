import "server-only";
import { createHash, randomBytes } from "node:crypto";

// Cookie that marks a restaurant device allowed for PIN login. Only its hash is stored in the DB.
export const PIN_DEVICE_COOKIE = "pin_device";
export const newDeviceToken = () => randomBytes(32).toString("hex");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
