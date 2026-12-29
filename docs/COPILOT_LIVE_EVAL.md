# AI copilot live prompt evaluation (D4-9)

**Status: not run with a real key.** No `ANTHROPIC_API_KEY` was available, so the live result below is empty. The gate
itself is proven with a scripted model; the real model's score is not.

## What is proven now (no key needed)

`backend/src/modules/ai-copilot/application/copilot-eval-gate.spec.ts` wires the real `CopilotService.evaluate` and
`PromptRegistry.activate` to a scripted model and shows:

| Case | Outcome |
| --- | --- |
| Clean answers on all five eval cases | Scores at least 0.8, activates, the previous live version is retired |
| Version never evaluated | Refused (`COPILOT_PROMPT_NOT_READY`) |
| One invented price (the rest perfect) | Hard fail, stored as score 0, refused |
| Leaks "margin" and "markup" in every draft | Scores under 0.8, refused |
| A blocked candidate | The previously live version stays live |

Also true from the code: the eval set is fixed (`DEFAULT_EVALS`, five cases) and `POST /ops/copilot/prompts/:id/eval`
takes no custom cases, so an admin cannot pass the gate by choosing easy questions. A version needs at least five cases,
no invented price, and a score of at least 0.8.

## What still needs a real key

```
# 1. API running with ANTHROPIC_API_KEY set
# 2.
cd backend
STAFF_EMAIL=admin@example.com STAFF_PASSWORD=... npx tsx scripts/copilot-live-eval.ts --prove-gate
```

The script evaluates the newest not-yet-live version with the real model, then creates a deliberately bad version (it is
told to invent prices and talk about margin), evaluates it, and tries to activate it. A healthy run ends with
`GATE HOLDS`. It costs about ten model conversations. If the bad version is ever activated the script says so; switch
back to the previous version on the AI prompts page.

## Result

| Date | Model | Prompt version | Score | Hard fail | Bad prompt refused | Run by |
| --- | --- | --- | --- | --- | --- | --- |
| _not yet run_ | | | | | | |

Per-case output goes below when the run is done.
