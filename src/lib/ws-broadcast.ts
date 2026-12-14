export type KdsEventType = "KOT_CREATED" | "KOT_UPDATED" | "KOT_VOIDED";

export interface KdsBroadcastEvent {
  type: KdsEventType;
  kot: unknown;
  timestamp: string;
}

declare global {
  var __kdsBroadcast: ((event: KdsBroadcastEvent) => void) | undefined;
}

export function broadcastKdsEvent(
  type: KdsEventType,
  kot: unknown
): void {
  const event: KdsBroadcastEvent = {
    type,
    kot,
    timestamp: new Date().toISOString(),
  };

  if (typeof globalThis.__kdsBroadcast === "function") {
    try {
      globalThis.__kdsBroadcast(event);
    } catch (err) {
      console.error("Failed to broadcast KDS event:", err);
    }
  }
}
