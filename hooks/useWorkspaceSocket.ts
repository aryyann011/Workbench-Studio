"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { useAuth } from "@clerk/nextjs"
import { supabase } from "@/lib/supabase"
import { RealtimeChannel, RealtimePresenceState } from "@supabase/supabase-js"
import { useAppStore } from "@/lib/store"

const PRIVATE_CHANNELS = process.env.NEXT_PUBLIC_REALTIME_PRIVATE !== "false";

const workspaceChannels = new Map<string, RealtimeChannel>();
const pendingTimelineSync = new Set<string>();

function sendTimelineState(channel: RealtimeChannel) {
    const { nodes, edges } = useAppStore.getState();
    channel.send({
        type: 'broadcast',
        event: 'sync-timeline',
        payload: { nodes, edges }
    });
}

export function broadcastTimelineSync(workspaceId: string) {
    const channel = workspaceChannels.get(workspaceId);

    if (!channel) {
        // The channel may not be subscribed yet (e.g. right after AI generation).
        // Remember the workspace and flush the latest state as soon as subscribe() fires.
        pendingTimelineSync.add(workspaceId);
        return;
    }

    sendTimelineState(channel);
}

export function useWorkspaceSocket(workspaceId: string, currentUserId?: string | null) {
    const { getToken } = useAuth();
    const getTokenRef = useRef(getToken);

    useEffect(() => {
        getTokenRef.current = getToken;
    }, [getToken]);

    const [isConnected, setIsConnected] = useState<boolean>(false)
 
    const [channel, setChannel] = useState<RealtimeChannel | null>(null)
    const [cursors, setCursors] = useState<Record<string, {x : number, y : number, lastUpdated: number}>>({})
    const [presence, setPresence] = useState<RealtimePresenceState<Record<string, unknown>>>({})

    // Broadcast full state to all connected clients (for AI generation, code changes, etc.)
    const broadcastSync = useCallback(() => {
        if (!channel || !isConnected) return;
        sendTimelineState(channel);
    }, [channel, isConnected]);

    useEffect(() => {
        if (!workspaceId || workspaceId === "new") return;

        let cancelled = false;
        let tokenRefreshTimer: ReturnType<typeof setInterval> | undefined;
        let myChannel: RealtimeChannel | null = null;

        const connect = async () => {
            if (PRIVATE_CHANNELS) {
                const token = await getTokenRef.current();
                if (cancelled) return;

                if (!token) {
                    console.warn("[NETWORK] Realtime disabled: no Clerk session token. Private workspace channels require a signed-in user.");
                    return;
                }

                await supabase.realtime.setAuth(token);
                if (cancelled) return;
            }

            const newChannel = supabase.channel(`workspace-${workspaceId}`, {
                config: {
                    ...(PRIVATE_CHANNELS ? { private: true } : {}),
                    presence: {
                        key: currentUserId || 'anonymous',
                    },
                },
            });
            myChannel = newChannel;

            newChannel.on('presence', { event: 'sync' }, () => {
                const state = newChannel.presenceState();
                setPresence(state);
            });

            newChannel.on(
                'broadcast',
                {event : 'cursor-move'},
                (incoming) => {
                    const {x, y, userId} = incoming.payload;

                    // Filter out our own cursor from other tabs/windows
                    if (currentUserId && userId === currentUserId) return;

                    setCursors((prev) => ({
                        ...prev,
                        [userId] : {x, y, lastUpdated: Date.now()}
                    }))
                }
            );

            newChannel.on(
                'broadcast',
                {event : 'node-move'},
                (incoming) => {
                    const {nodeId, position} = incoming.payload;
                    useAppStore.getState().handleRealtimeChanges(nodeId, position);
                }
            );

            newChannel.on(
                'broadcast',
                {event : 'edge-create'},
                (incoming) => {
                    const {Connection} = incoming.payload
                    useAppStore.getState().onConnect(Connection)
                }
            );

            newChannel.on(
                'broadcast',
                {event : 'node-delete'},
                (incoming) => {
                    const {nodeId} = incoming.payload
                    useAppStore.getState().removeNodeRemotely(nodeId)
                }
            );

            newChannel.on(
                'broadcast',
                {event : 'sync-timeline'},
                (incoming) => {
                    const {nodes, edges} = incoming.payload
                    useAppStore.getState().SetTheGraph(nodes, edges)
                }
            );

            newChannel.on(
                'broadcast',
                {event : 'node-start'},
                (incoming) => {
                    const {nodeId, userId} = incoming.payload;
                    useAppStore.getState().handleNodeStart(nodeId, userId)
                }
            );

            newChannel.on(
                'broadcast',
                {event : 'node-stop'},
                (incoming) => {
                    const {nodeId} = incoming.payload
                    useAppStore.getState().handleNodeStop(nodeId)
                }
            );

            newChannel.subscribe((status) => {
                if (status === 'SUBSCRIBED') {
                    workspaceChannels.set(workspaceId, newChannel)
                    setIsConnected(true)
                    setChannel(newChannel)
                    console.log(`📡 [NETWORK] Successfully subscribed to workspace-${workspaceId}`)

                    if (currentUserId) {
                        newChannel.track({ userId: currentUserId, onlineAt: new Date().toISOString() });
                    }

                    if (pendingTimelineSync.delete(workspaceId)) {
                        sendTimelineState(newChannel);
                    }
                }
                if (status === 'CLOSED') {
                    workspaceChannels.delete(workspaceId)
                    setIsConnected(false)
                    setChannel(null)
                }
                if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                    console.warn(
                        `[NETWORK] Realtime ${status} for workspace-${workspaceId}. ` +
                        "If private channels are enabled, confirm Clerk is configured as a Supabase Third-Party Auth provider and the realtime.messages policies were applied."
                    );
                }
            });

            if (PRIVATE_CHANNELS) {
                // Clerk session tokens are short-lived; keep the Realtime auth token fresh.
                tokenRefreshTimer = setInterval(async () => {
                    const refreshed = await getTokenRef.current();
                    if (refreshed) {
                        await supabase.realtime.setAuth(refreshed);
                    }
                }, 50_000);
            }
        };

        connect();

        // Cleanup stale cursors after 3 seconds of inactivity
        const cleanupInterval = setInterval(() => {
            const now = Date.now();
            setCursors(prev => {
                const next = { ...prev };
                let changed = false;
                for (const id in next) {
                    if (now - next[id].lastUpdated > 3000) {
                        delete next[id];
                        changed = true;
                    }
                }
                return changed ? next : prev;
            });
        }, 1000);

        return () => {
            cancelled = true;
            if (tokenRefreshTimer) clearInterval(tokenRefreshTimer);
            clearInterval(cleanupInterval);
            pendingTimelineSync.delete(workspaceId);
            if (myChannel) {
                if (workspaceChannels.get(workspaceId) === myChannel) {
                    workspaceChannels.delete(workspaceId);
                }
                supabase.removeChannel(myChannel);
                myChannel = null;
            }
        }
    }, [workspaceId, currentUserId])

    return { isConnected, channel, cursors, presence, broadcastSync };
}
