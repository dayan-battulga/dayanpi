import { useFetched } from "@/hooks/useFetched";
import type { Reply } from "@/lib/http";
import type { TheirDesk } from "@/lib/types";

const REFRESH_S = 30; // the numbers off their logs; the state and timer come live from the room stream
const isAnswered = (answer: Reply<TheirDesk>) => answer.status !== 0; // offline for a moment keeps what's showing

export interface TheirDeskReply {
  desk: TheirDesk | null; // null while it loads
  missing: boolean; // nobody by that name
}

// Someone's desk from /api/people/<username>: asked again when what they share changes (so a piece fades in or out
// right away) and every REFRESH_S.
export function useTheirDesk(username: string | null, shares: string, now: number): TheirDeskReply {
  const path = username == null ? null : `/api/people/${encodeURIComponent(username)}`;
  const fetched = useFetched<TheirDesk>(username ?? "", path, `${shares} ${Math.floor(now / REFRESH_S)}`, isAnswered);
  // Someone else's reply never shows under a new name while theirs loads.
  const shown = fetched?.key === username ? fetched : null;
  return { desk: shown?.body ?? null, missing: shown?.status === 404 };
}
