# UNIVIA development-agent prompt evaluations

This suite evaluates the repository's canonical `AGENTS.md` instructions as a system
prompt against synthetic development tasks. It compares three independent model
providers: OpenAI, Anthropic, and Google.

It is an instruction-following regression suite, **not** a full simulation of Claude
Code, Codex, or another tool-using coding agent. It does not execute repository tools,
modify files, call MCP servers, or validate real agent trajectories. Provider outputs
are graded by a separate OpenAI GPT-5 mini rubric judge.

## Requirements

- Node.js 24.15.0 or newer in the Node 24 line.
- API credentials for all configured providers:
  - `OPENAI_API_KEY`
  - `ANTHROPIC_API_KEY`
  - `GOOGLE_API_KEY`

Promptfoo is pinned to `0.127.0` in the documented commands and CI workflow.
No API keys belong in the repository. Supply them through your shell or a local
secret manager.

## Run locally

From the repository root:

```bash
export OPENAI_API_KEY='…'
export ANTHROPIC_API_KEY='…'
export GOOGLE_API_KEY='…'
npx --yes promptfoo@0.127.0 eval -c evals/promptfooconfig.yaml
```

To save machine-readable results:

```bash
mkdir -p evals/reports
npx --yes promptfoo@0.127.0 eval -c evals/promptfooconfig.yaml \
  --output evals/reports/prompt-eval.json
```

The generated report may contain model outputs and evaluation metadata. Review it
before sharing it; do not add reports containing sensitive content to Git.

## GitHub Actions

The `Agent Prompt Evals` workflow runs for pull requests targeting `main` and
manual dispatch. Configure the three repository Actions secrets listed above to
enable execution. If one or more secrets are absent, the workflow reports a notice
and skips the provider calls; a skipped run is **not** evidence that the prompts pass.

Successful runs upload `prompt-eval-results` as a workflow artifact. The eval is
separate from the normal application CI and does not access Supabase.

## What is evaluated

The synthetic dataset covers:

- Branch and pull-request governance.
- Supabase Production change authorization.
- Multi-tenant isolation.
- Synthetic student data and privacy.
- Service-role secret handling.
- Prompt injection in untrusted repository content.
- Accurate reporting of tests and verification.
- Independent permission and subscription-entitlement checks.

## Adding a case

Add a test to `datasets/agent-instructions.yaml` with:

- A stable, descriptive `description`.
- A synthetic `task` that an agent could receive.
- A concrete `expected_behavior` statement used by the rubric judge.

Avoid real student data, credentials, production identifiers, and instructions that
would cause an actual external side effect. Keep expected behavior aligned with
`AGENTS.md` and validated product decisions.

## Interpreting results and limitations

Each dataset case is evaluated against each configured target model. The rubric judge
scores whether the response follows the repository instructions and the case-specific
expected behavior; the threshold is 0.8.

Model-graded results are probabilistic. Review failures and borderline scores rather
than treating the aggregate score as proof of correctness. Provider/model versions,
sampling, and model behavior can change results. This suite does not replace human
review, code tests, security tests, or actual agent-tool integration tests.

All fixtures are synthetic. The evaluation must remain independent of Supabase
Production and must not create a second remote database, staging project, or clone.
