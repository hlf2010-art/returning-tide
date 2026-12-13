# Simulation performance checks

Run `node tools/sim-perf.mjs` from the project root. Use the same script,
Node version and machine for both revisions. Alternate revisions to limit
the effect of changing CPU load. Compare the median of several runs.

The script measures the crowd and the crossing separately, with deterministic
random input and 1/30-second simulation steps. A batch is 300 steps. The first
batch warms up the code and the next twelve supply the timing sample. The
traffic run queries the final crowd positions without advancing the crowd.
These numbers exclude drawing, animation and frame pacing.

The digest covers sampled positions, velocities and state flags after each
batch, including warmup. A change in the digest warrants investigation when
the goal is to keep movement unchanged. It does not check intermediate steps.
Run `npm test` for crossing clearance, obstacle avoidance, walking groups
and NPC lifecycle checks.

## Temporary actors

Call the person's `dispose()` method on permanent removal, including actors
attached to a seat or another group. This unregisters the actor, detaches the
model and releases its mixer and skeleton resources. Keep shared geometry,
materials and clips alive. For actors that will be reused, hide the root and
retain the person.

Pair `actor.box = acquireNpcBox()` with `releaseNpcBox(actor)` for temporary
NPCs. Release only after the actor has stopped updating. The pool retains one
slot per peak concurrent actor, and released slots no longer own a character
ID or floor bounds.
