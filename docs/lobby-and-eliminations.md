# Lobby readiness, custom timers and elimination review

This guide covers the live app in `packages/client` and `packages/server`. The separate design demo does not exercise server checks.

## Start a local review

Use Node.js 22 or later and npm 10 or later. Run the following from the repository root.

```sh
npm ci
npm run typecheck
npm run build
npm test -- --no-file-parallelism --testTimeout=20000
npm start
```

Open [localhost on port 3000](http://localhost:3000/). Use separate browser profiles for independent players. To test with bots, set `DEMO_ACCESS_ID` and `DEMO_ACCESS_CODE` in the server environment before starting it. Use local test values and keep them out of source control.

## Lobby and rematch

1. Create a room with four or more players. Confirm everyone starts in Waiting. Each person including the host taps **I am ready** on their own device. The roster and ready count update for everyone.
2. Test speaker audio on the host. Leave one player unready. Start game stays disabled. Once all players are connected and ready and the configuration is valid, the host can start manually.
3. Undo readiness, disconnect a player or add a player. Verify that start is blocked again. A disconnected player must reconnect and confirm again or be removed by the host.
4. Start the match. The private role peek and acknowledgement are a separate step. After Play Again or a restart to the lobby, humans must confirm again. Demo bots start ready.

The authenticated `room:ready` event accepts only `{ ready: boolean }`. The server derives the player from the socket. It exposes `players[].lobbyReady` in lobby snapshots and rejects an otherwise valid `room:start` with `PLAYERS_NOT_READY` before assigning roles. Speaker unlock remains a host browser check.

## Demo timers

| Setting | Accepted seconds | Demo default | Regular room default | Example |
| --- | ---: | ---: | ---: | ---: |
| Wake buffer | 3–15 | 5 | 5 | 8 |
| Night turn | 15–90 | 20 | 30 | 36 |
| Discussion | 30–600 | 45 | 180 | 125 |
| Voting | 15–180 | 25 | 60 | 54 |

Enter the examples in Customize rules. Change the reveal mode, close the panel and refresh after saving. Check all four values. An out-of-range entry must show an error and block start. Try starting directly from the last input to check the pending save.

In a demo, the example night has an 8-second wake buffer followed by 36 seconds of action. Confirm early as Killer or Doctor and check that the deadline holds. Submit all ballots early and check that voting still lasts 54 seconds. Repeat on the next round. Explicit night and voting settings opt out of their respective early finishes independently. Unedited demo timers and ordinary rooms retain the usual early completion rules. Host controls can still advance supported phases.

## Information visible before game over

| Event | Classic (default) | Masked |
| --- | --- | --- |
| Killer voted out | Name and Killer role | Name only |
| Villager, Doctor or Police voted out | Name only | Name only |
| Night victim | Name only | Name only |
| No elimination | No role | No role |
| Game over | All roles and results | All roles and results |

Check both the player list and public history. In Masked, a voted-out Killer gets the same neutral personal view as any other voted-out player. Private role peeks and Police verdicts remain separate from public disclosure.

## Spectators and final results

- Compare a voted-out player, a night victim and a voted-out Classic Killer. Check that the original elimination round survives refresh and subsequent rounds.
- Toggle **Watch Game** and return. Check discussion, read-only vote progress and the static sleeping screen. Night turns must not expose the active role. Eliminated Killers cannot access teammate selections. Eliminated hosts retain host controls.
- Leave one eliminated player on their personal view and another in Watch Game. Finish the match. Compare the winner, roster, roles and history on those devices and a surviving player's device. A decisive night kill goes directly to the summary with the last victim named.

## Review and rollout

- [Events](../packages/shared/src/events.ts), [schemas](../packages/shared/src/schemas.ts) and [types](../packages/shared/src/types.ts) define the wire changes.
- [Game engine](../packages/server/src/engine/gameEngine.ts) owns start checks and deadlines. [State projection](../packages/server/src/projection/stateProjector.ts) filters public roles. [Spectator selection](../packages/client/src/screens/spectator.ts) yields to game over.
- [Socket tests](../tests/unit/socketGateway.test.ts), [privacy tests](../tests/unit/stateProjector.test.ts), [spectator tests](../tests/unit/spectator.test.ts) and the [eight-player lifecycle](../tests/integration/fullGame.test.ts) cover the key boundaries.
- Deploy client, shared package and server together. Older clients cannot send readiness. The old `ROLE_REVEAL` and `KILLER_REVEAL` **mode values** and the `revealedIsKiller` field are removed. The initial `ROLE_REVEAL` **phase** remains. Refresh cached PWA clients before joining.
- Schedule restarts between matches because rooms are in memory. If rollback is needed, restore the previous client and server together.
