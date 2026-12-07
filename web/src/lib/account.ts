import { request } from "@/lib/http";
import { loadPage } from "@/lib/navigation";

// The Pi checks all of these again; the page only says them up front.
export const ROOM_SIZE = 6; // seats in a room, rooms.ROOM_SEATS
export const ACCOUNTS_MAX = 24; // accounts.MAX_ACCOUNTS: 4 rooms of 6
export const ROOM_NAME_MAX = 32; // focus/rooms.py
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 256;
export const NAME_MAX = 40;
export const USERNAME_MAX = 32;

// Out to the front door (WelcomePage), the page a signed-out / lands on anyway.
export async function signOut(): Promise<void> {
  await request("POST", "/api/logout");
  loadPage("/welcome");
}
