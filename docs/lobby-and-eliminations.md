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

1. Create a room. Only guests see **I am ready** and can undo it. The roster shows no Waiting label for the host. An eight-player demo starts at **7 of 7 ready**.
2. Check the hint above **Start game**. It should show only the first blocker in this order: fewer than four players, invalid rules or timers, number of guests still needed, then speaker unlock.
3. Test speaker audio and start. This confirms the host's readiness. Try undoing guest readiness, adding a player or disconnecting one before start. The guest must reconnect and confirm again or be removed.
4. Role acknowledgement after starting remains separate. Play Again resets guest readiness. Bots remain ready.

The authenticated `room:ready` event accepts only `{ ready: boolean }` for the sender. Host requests have no effect. Only guests have `players[].lobbyReady` in lobby snapshots. An otherwise valid `room:start` fails with `PLAYERS_NOT_READY` if anyone is disconnected or any guest is unready. Speaker unlock remains a host browser check.

## Demo timers

| Setting | Accepted seconds | Demo default | Regular room default | Example |
| --- | ---: | ---: | ---: | ---: |
| Wake buffer | 3–15 | 5 | 5 | 8 |
| Night turn | 15–90 | 20 | 30 | 36 |
| Discussion | 30–600 | 45 | 180 | 125 |
| Voting | 15–180 | 25 | 60 | 54 |

Enter the examples in Customize rules. Change the reveal mode, close the panel and refresh after saving. Check all four values. An empty or out-of-range entry must show an error and block start. Try starting directly from the last input to check the pending save.

Demo and regular rooms use the same maximum deadlines. With the example values, each night turn begins with an 8-second wake buffer and up to 36 seconds of action. Confirm early as all living Killers or Doctors. Their phase should wind down in five seconds or less without extending the deadline. Pause two seconds into a five-second wind-down and resume. The bar should show three seconds left on the five-second scale.

Submit all ballots before 54 seconds and verify immediate resolution or tie handling. Repeat after changing the timers back to their defaults and after Play Again. No hidden timer overrides should remain.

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
- Toggle **Watch Game** and return. Check discussion, read-only vote progress and the static sleeping screen. Night turns must not expose the active role. Eliminated Killers cannot access teammate selections. Eliminated hosts open Watch Game by default with Start discussion, End discussion and vote, Open revote now or Continue as appropriate. Switch to the personal view and back.
- A newly voted-out player sees the full tally during that vote resolution. The next phase opens spectator mode unless the match ends. Earlier victims retain their chosen view.
- At game over, have a voted-out Classic Killer leave. Their public vote verdict must remain in history. Repeat in Masked and verify that no role was added to the vote entry.
- Leave one eliminated player on their personal view and another in Watch Game. Finish the match. Compare the winner, roster, roles and history on those devices and a surviving player's device. A decisive night kill goes directly to the summary with the last victim named.

## Review and rollout

- [Events](../packages/shared/src/events.ts), [schemas](../packages/shared/src/schemas.ts) and [types](../packages/shared/src/types.ts) define the wire changes.
- [Game engine](../packages/server/src/engine/gameEngine.ts) owns start checks and deadlines. [State projection](../packages/server/src/projection/stateProjector.ts) filters public roles. [Spectator selection](../packages/client/src/screens/spectator.ts) yields to game over.
- [Socket tests](../tests/unit/socketGateway.test.ts), [privacy tests](../tests/unit/stateProjector.test.ts), [spectator tests](../tests/unit/spectator.test.ts) and the [eight-player lifecycle](../tests/integration/fullGame.test.ts) cover the key boundaries.
- Deploy client, shared package and server together. Older clients cannot send readiness. The old `ROLE_REVEAL` and `KILLER_REVEAL` **mode values** and the `revealedIsKiller` field are removed. The initial `ROLE_REVEAL` **phase** remains. Refresh cached PWA clients before joining.
- Schedule restarts between matches because rooms are in memory. If rollback is needed, restore the previous client and server together.
