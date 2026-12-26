# Performance investigation

A number supports a decision only when you know what limits it. For a quick ballpark that someone asked for, one run is enough. Say that it is one run, and check that the work happened without errors. A choice between options is never a ballpark.

## Before you measure

- Write the claim you expect to make, in the words you would use: "Export is 30% faster at p50 on the 60,000-row dataset."
- Name the result that would change the decision. If no result would, do not measure.
- Read the measurement script. Note what it times, counts and ignores.
- Check whether the machine is busy, with `uptime` for load and `nproc` (or `sysctl -n hw.ncpu` on macOS) for cores. If you cannot make it quiet, alternate the versions so both see the same noise, and say so.
- Capture a baseline that you can repeat with the same procedure after the change.

## Find what limits it

Ask "Why is it not twice as fast?" Name the resource or code path that bounds the result: one core, a lock, the disk, the network or the load generator itself. Get the answer from a profile or system counters, then map it to source. A guess from reading code is not a limiter.

Profile in a run whose time you do not report, because profilers slow the work down. Use what the platform offers: a runtime profiler (`node --cpu-prof`, `py-spy`, `perf`), per-process CPU (`top`, `pidstat`), I/O wait or system call counts (`strace -c` on Linux).

If a change did not move the number, the limiter explains why. Find it before you call the change useless.

## Try the cheapest kind of fix first

1. Do not do the work. Stop producing results that nothing uses.
2. Do it once and keep the result.
3. Do it less often.
4. Do it later.
5. Do it when nobody is waiting.
6. Do it concurrently.
7. Do it more cheaply.

Stop when you meet the target. Each later step tends to add more to maintain. A cache adds invalidation and concurrency adds ordering, so count those costs too.

## Challenge the number

1. **Did the work happen?** Confirm that it ran inside the timed region. The request reached the server, the rows were written, the result was used. Generators nobody iterates and promises nobody awaits are very fast.
2. **Did it fail?** Count errors and check that the outputs are correct, not only present. Rejections are often fast. Timeouts and retries are slow.
3. **Was each side configured fairly?** Use release builds, production settings, the same data and versions, and caches as warm as production sees them. If one side runs on defaults, you compared configurations. A missing index or a commit per row is a setting to fix before you pick a winner.
4. **Is it possible?** Compare bytes per second with the bandwidth, and operations times cost with the cores you have. Removing a piece that takes 10% of the run can make the run at most about 11% faster. A result beyond the limit measured something else.
5. **Does it repeat?** Run each side at least five times, alternating A, B, A, B, so warmup and drift favor neither. Report the median and range. A gap smaller than the variation is no measurable difference. When it is close, use a rank-sum test or the benchmark tool's own statistics.
6. **Does it matter?** Next to a small benchmark, measure the whole path a user waits on, with realistic data and concurrency. Making a helper faster cannot save more than the share of the request it takes.

## Report it

Lead with the verdict: faster, slower, no measurable difference or inconclusive. Give the number with its unit, run count, range and limiter:

> p50 fell from 41 ms to 33 ms. Median of 7 runs per side, range 32 to 35 ms after. Bound by JSON parsing on one core.

Call it inconclusive when you claim a difference but cannot name the limiter, when one side ran with unfair settings, or when you could not confirm that the work happened without errors. Name the gap. Keep one primary number in the summary and link to the raw runs.
