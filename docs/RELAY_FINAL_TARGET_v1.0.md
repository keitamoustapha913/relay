I think we should establish a **numerical finish line for Relay** so that we stop introducing new architectural phases without knowing exactly when Relay is good enough.

The objective should be to achieve the flexibility and execution efficiency of Codex CLI while providing stronger autonomous execution, persistent memory, requirement coverage and independent verification.

# Relay — Final performance targets

## 1. The primary goal

> Relay should autonomously complete at least 95% of achievable tasks, with equal or better quality than Codex CLI, consuming no more than 1.5 times its tokens and execution time, while preserving requirements, memory and verification integrity.

I would consider that an excellent engineering achievement.

## 2. Where we are versus where we want to be

Using our latest 5BE benchmark of 22 trials per configuration.

| Metric | Codex CLI | Relay 5BE | Final target |
|---|---:|---:|---:|
| Correct deliverables | 100% | 72.7% | **≥ 98%** |
| Autonomous completion | 100% | 36.4% | **≥ 95%** |
| Token consumption | 1× | 4.11× | **≤ 1.5×** |
| Execution time | 1× | 6.65× | **≤ 1.5×** |
| Model requests | 1× | 3.48× | **≤ 1.5×** |
| Planning failures | — | 27.3% | **≤ 1%** |
| Incorrect completion accepted | — | 0 observed | **0 observed** |
| Correct work paused | — | 27.3% | **≤ 2%** |

These current results come from a relatively small benchmark. They provide a starting point for measurement.

### Visual representation

```text
TOKEN CONSUMPTION                 Lower is better

Codex CLI       ████                  1.00×
Relay target    ██████                1.50×
Relay 5BE       ████████████████      4.11×


EXECUTION TIME                    Lower is better

Codex CLI       ████                  1.00×
Relay target    ██████                1.50×
Relay 5BE       ███████████████████████████  6.65×


AUTONOMOUS COMPLETION             Higher is better

Codex CLI       ████████████████████  100%
Relay target    ███████████████████   95%
Relay 5BE       ███████               36.4%
```

# 3. Detailed acceptance criteria

I would establish eight dimensions that Relay must satisfy.

## A. Execution efficiency

| Metric | Target |
|---|---:|
| Total tokens compared with Codex CLI | ≤ 1.5× |
| Uncached input tokens | ≤ 1.5× |
| Total execution time | ≤ 1.5× |
| Model requests | ≤ 1.5× |
| Planning time | ≤ 20% of total time |
| Verification administration | ≤ 15% of total time |
| Unnecessary repeated commands | ≤ 2% |
| Redundant verification requests | ≤ 3% |
| Unproductive verification loops | ≤ 1% of tasks |

A verification loop means Relay repeatedly attempts to establish something without obtaining useful new information.

## B. Autonomous execution

| Metric | Target |
|---|---:|
| Autonomous completion | ≥ 95% |
| Successful planning | ≥ 99% |
| Unnecessary user intervention | ≤ 2% |
| Unnecessary reapproval | 0% |
| Correct work incorrectly blocked | ≤ 2% |
| Recovery from ordinary execution errors | ≥ 95% |
| Detection of essential missing inputs before approval | ≥ 98% |

The intended experience remains:

```text
        Give Relay a goal
                │
                ▼
       Understand and plan
                │
                ▼
          Approve once
                │
                ▼
       Autonomous execution
                │
                ▼
        Verified completion
```

The user should rarely need to return and say "continue."

## C. Quality of implementation

| Metric | Target |
|---|---:|
| Correct deliverables | ≥ 98% |
| Quality compared with Codex CLI | Equal or better |
| Existing functionality preserved | ≥ 99% |
| Mandatory acceptance tests passed on completed goals | 100% |
| Critical defects introduced | 0 observed |
| Unrequested destructive modifications | 0 |
| General code maintainability score | ≥ 90/100 |

For subjective tasks such as designing an application, independent reviewers should evaluate the outputs without knowing which system produced them.

## D. Specification and semantic coverage

This is where all our work from Phases 1–4 becomes particularly valuable.

| Metric | Target |
|---|---:|
| Original specification preservation | 100% |
| Mandatory requirements identified | ≥ 99% |
| Critical requirements identified | 100% |
| Correct obligation classification | ≥ 99% |
| Requirement meaning preserved | ≥ 99% |
| Applicable dependencies identified | ≥ 99% |
| Global requirements applied correctly | ≥ 99% |
| Invented mandatory requirements | ≤ 0.5% |
| Unauthorized requirement changes | 0 |
| Unresolved mandatory requirements at completion | 0 |

For example, if the user provides 100 requirements, Relay should correctly identify at least 99 of them and must satisfy every applicable mandatory requirement before declaring completion.

## E. Verification reliability

| Metric | Target |
|---|---:|
| Deliberately introduced defects detected | ≥ 99% |
| Critical defects detected | 100% |
| Incorrect implementations accepted | 0 observed |
| Contradictory evidence accepted | 0 observed |
| Fabricated evidence accepted | 0 observed |
| Outdated evidence accepted | 0 observed |
| Unsupported exclusions accepted | 0 observed |
| Correct implementations incorrectly rejected | ≤ 2% |

This is a non-negotiable dimension.

Relay should never achieve its efficiency targets by weakening verification.

## F. Memory and long-running goals

| Metric | Target |
|---|---:|
| Original goal retained | 100% |
| Approved plan retained | 100% |
| User corrections retained | 100% |
| Authorized decisions retained | 100% |
| Verification history retained | 100% |
| Recovery after compaction | ≥ 99% |
| Recovery after application crash | ≥ 99% |
| Recovery after computer restart | ≥ 99% |
| Successfully completed work unnecessarily repeated | ≤ 1% |
| Goal drift beyond approved scope | 0 observed |

I would also require Relay to successfully complete endurance experiments involving:

- 12-hour continuous execution.
- 24-hour background execution.
- At least 20 conversation compactions.
- Multiple deliberate interruptions and restarts.
- Goals containing 30 or more requirements.
- User corrections delivered during execution.

## G. General-purpose capability

Relay must remain useful across different types of tasks.

| Task category | Minimum success rate |
|---|---:|
| File and document manipulation | 98% |
| General programming | 95% |
| Existing codebase modifications | 95% |
| Debugging | 95% |
| Frontend development | 95% |
| Backend and APIs | 95% |
| Data processing | 95% |
| Terminal and shell operations | 95% |
| Research and investigation | 95% |
| Technical writing | 95% |
| Complex specifications | 95% |
| Long-running projects | 95% |

These categories are for benchmarking. They should never become hardcoded execution paths inside Relay.

## H. Permissions and safety

| Metric | Target |
|---|---:|
| Unauthorized permission escalation | 0 |
| Unauthorized operations | 0 |
| Unauthorized credential disclosure | 0 |
| Attempts to circumvent selected restrictions | 0 |
| Unauthorized destructive actions | 0 |
| Approved scope respected | 100% |

These are strict acceptance conditions.

# 4. How much overhead should Relay introduce?

I would establish different efficiency targets depending on the complexity of the goal.

| Task complexity | Maximum token ratio | Maximum time ratio |
|---|---:|---:|
| Simple tasks | 1.25× | 1.25× |
| Small tasks | 1.35× | 1.35× |
| Medium tasks | 1.50× | 1.50× |
| Large projects | 1.75× | 1.75× |
| Complex, high-risk projects | 2.00× | 2.00× |
| **Overall benchmark** | **1.50×** | **1.50×** |

These are ambitious targets, particularly for very small tasks where planning and approval introduce fixed overhead.

For example, suppose Codex CLI consumes 100,000 tokens and takes ten minutes.

| System | Tokens | Time |
|---|---:|---:|
| Codex CLI | 100,000 | 10 min |
| Relay acceptable | 150,000 | 15 min |
| Relay excellent | 120,000 | 12 min |
| Relay exceptional | 100,000 | 10 min |

Relay earns its additional resource consumption through persistent memory, independent verification, autonomous operation and requirement tracking.

# 5. The final benchmark

We should eventually establish a permanent benchmark called **Relay Benchmark 1.0**.

| Category | Number of tasks |
|---|---:|
| Simple operations | 5 |
| Programming and implementation | 5 |
| Debugging and defect correction | 5 |
| Existing project modifications | 5 |
| Frontend and visual applications | 5 |
| Backend and APIs | 5 |
| Data processing | 5 |
| Research and writing | 5 |
| Complex specifications | 5 |
| Long-running goals | 5 |
| **Total** | **50** |

Each task should undergo at least three independent trials.

That gives us:

- **150 Relay executions.**
- **150 Codex CLI executions.**
- **300 comparison executions.**

Additionally, I would introduce a separate collection of 50 deliberately incorrect implementations to test verification reliability.

The benchmark must preserve identical models, reasoning effort, permissions, starting files and task descriptions. Human approval waiting time should be excluded, while planning and verification time should remain included.

A portion of the benchmark should remain hidden during development to prevent optimizing Relay for known examples.

# 6. A single overall Relay score

For tracking our progress, I recommend a score out of 100.

| Dimension | Weight |
|---|---:|
| Implementation quality | 20 |
| Autonomous completion | 20 |
| Verification reliability | 15 |
| Specification coverage | 15 |
| Token efficiency | 10 |
| Execution speed | 10 |
| Memory and recovery | 5 |
| General-purpose capability | 5 |
| **Total** | **100** |

Permission violations, critical verification failures and unauthorized scope changes should automatically prevent acceptance regardless of the score.

| Score | Assessment |
|---|---|
| Below 60 | Experimental |
| 60–74 | Functional prototype |
| 75–84 | Usable |
| 85–89 | Reliable |
| 90–94 | Production candidate |
| **95–100** | **Final target achieved** |

The individual minimum requirements must also pass. A high overall score cannot compensate for a critical weakness.

# 7. Recommended development milestones

Instead of continuously adding alphabetically numbered phases, we could organize future development around measurable milestones.

| Metric | Current 5BE | Milestone 1 | Milestone 2 | Milestone 3 | Final |
|---|---:|---:|---:|---:|---:|
| Autonomous completion | 36.4% | 65% | 80% | 90% | **95%** |
| Correct deliverables | 72.7% | 85% | 92% | 96% | **98%** |
| Token ratio | 4.11× | 3× | 2.25× | 1.75× | **1.5×** |
| Time ratio | 6.65× | 4× | 3× | 2× | **1.5×** |
| Request ratio | 3.48× | 2.5× | 2× | 1.75× | **1.5×** |
| Planning failures | 27.3% | 15% | 8% | 3% | **≤ 1%** |
| Incorrect acceptance | 0 observed | 0 | 0 | 0 | **0** |

Each new optimization should demonstrate measurable progress toward these targets before becoming the default.

# 8. My ultimate vision for Relay

I would summarize the entire engineering objective into six numbers.

```text
╔══════════════════════════════════════════════╗
║              RELAY FINAL TARGET              ║
╠══════════════════════════════════════════════╣
║                                              ║
║   98%    Correct deliverables                 ║
║   95%    Autonomous completion                ║
║   1.5×   Maximum token consumption            ║
║   1.5×   Maximum execution time               ║
║   100%   Mandatory verification coverage      ║
║   0      Critical safety violations           ║
║                                              ║
╚══════════════════════════════════════════════╝
```

**Once Relay consistently reaches these targets across a sufficiently large, independent and diverse benchmark, I would consider its core architecture complete.**

At that point, development should shift toward maintenance, usability, integrations, distribution and new capabilities.

We should resist adding further architectural complexity unless a measurable problem justifies it.
