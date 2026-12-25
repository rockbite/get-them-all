# Get Them Out extraction

Source: Everybody Through, commit 4d8b1a81569c0b711d8dfded3ceb544a20f5c1ce. The source is read-only; its existing .idea/misc.xml modification is preserved.

## Approved product rules

- Identity: com.rockbite.getthemout.
- External integrations stay dormant until dedicated credentials, endpoints and products exist.
- Rescue opens first. Level 1 starts unlocked; rescuing everyone unlocks the next level. Cleared levels remain replayable.
- Preserve best-only gem rewards, including partial rescues and improvement on replay.
- Replay/retry is free in this prototype.
- Use original base door sensitivity and retain every authored level speed cap.
- Build is an empty independent page, ready for future mechanics.

## Implementation

Reuse all ten authored puzzle layouts and the original simulation, art, controls, audio, haptics, effects and result presentation. Adapt the standalone presentation/context, progression and service composition seams. Reuse the original UI kit, labels, input, modal stack, player settings, markers and save conventions.

Remove campaign bonus scheduling and production gameplay from application startup. Preserve reusable platform, shop/offer, currency, account, notification, analytics, configuration/A-B, localization and developer infrastructure without exposing unrelated features. Never invoke the original campaign migration or endpoints.

## Verification

Run progression/transaction/service tests, the original ten-level solution verifier, typecheck and production build. Exercise home, Build, Rescue, locked levels, entry, drag controls, exit/resume, retry, win/lose, replay and persistence in the browser. Verify original tracked-file hashes and Git baseline at the end. Native device/store checks require separate device/config provisioning and will be reported distinctly.
