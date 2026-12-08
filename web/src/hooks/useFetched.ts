import { useEffect, useState } from "react";
import { request, type Reply } from "@/lib/http";

export interface Fetched<T> {
  key: string; // what it was asked for, so one thing's answer never shows under another
  status: number;
  body: T | null; // only on a 2xx
}

// GETs path whenever key or refresh changes, and hands back the newest answer that counts (every one, unless told)
// with its key. An answer that lands after the key or refresh has moved on is dropped.
export function useFetched<T>(key: string, path: string | null, refresh: number | string, counts: (answer: Reply<T>) => boolean = () => true): Fetched<T> | null {
  const [fetched, setFetched] = useState<Fetched<T> | null>(null);
  useEffect(() => {
    let current = true;
    if (path != null) {
      void request<T>("GET", path).then((answer) => {
        if (current && counts(answer)) {
          setFetched({ key, status: answer.status, body: answer.body });
        }
      });
    }
    return () => {
      current = false;
    };
  }, [key, path, refresh]);
  return fetched;
}
