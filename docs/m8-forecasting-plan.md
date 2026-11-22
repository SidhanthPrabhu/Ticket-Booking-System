# M8 ticket-sales forecasting experiment

The user authorized M8 on 2026-11-22. The [project handoff](../TicketFlow_Project_Handoff_Updated.md#7-ml-rag-and-agentic-ai-roadmap) calls for an event or tier forecast, a simple baseline and supervised comparison, temporal validation, and justified integration. This experiment uses one performance per fictional event, covering concerts, films and stand-up. The seeded demo and load tests serve booking verification and do not provide representative sales history. No buyer data, external service or purchased dataset is needed.

At the start of a UTC day, forecast the number of tickets that will be confirmed in the next seven complete UTC days. The target counts observed sales within capacity. It cannot measure buyer demand after sell-out. Evaluate forecasts at 14 and 21 days after sales open in a 28-day sales window. Each origin uses a completed 14-day history. Capacity is known at publication. Both methods cap results at remaining capacity at the origin.

## Methods and evaluation

- The baseline repeats the trailing seven-day sales total for the next seven days.
- The candidate uses the median future sales share of the five nearest completed reference events in the same category and at the same sales age. Distance uses the two previous seven-day sales totals divided by capacity. The median share is multiplied by the current capacity. Use the baseline if fewer than five eligible analogues are available. This is a supervised nearest-neighbor comparison with a fixed rule and no fitted weights.
- Use separate chronological event cohorts for the reference set, model selection, holdout, and a later stress test. An analogue's entire event must have closed before or at the current cutoff. Each event appears in exactly one cohort. Choose the lower validation MAE, with a tie favoring the baseline. Freeze that choice before scoring the holdout and stress cohorts. Keep the per-window predictions from both methods.
- Report MAE in tickets, RMSE, signed bias, fallback and sell-out counts. Break down errors by category and forecast origin. The stress cohort adds unannounced shifts after day 14 to show sensitivity to changing sales conditions.

## Completion criteria

Produce a versioned dataset generator, results, row-level forecasts, reproducible check, and report that explains leakage boundaries and data limitations. Verify chronology, shared event isolation, cutoff handling, censoring and fallback. Show the evidence in the admin workspace, with both methods available for comparison and fictional data identified on screen. This experiment has no booking, pricing or inventory controls. Live use would need approved aggregate sales history and a fresh evaluation.
