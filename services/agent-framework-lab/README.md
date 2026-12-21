# Agent framework comparison lab

Optional FastAPI service for comparing AutoGen AgentChat sequential reviewers with a Semantic Kernel ChatCompletionAgent. Both endpoints accept synthetic text, have no action tools, and explicitly return advisory output for a human. Configure `OPENROUTER_API_KEY` and optionally `OPENROUTER_MODEL`, or `OPENAI_API_KEY` and `OPENAI_MODEL`, before calling the endpoints. They are not part of the main onboarding workflow and should not receive applicant documents.

The AutoGen example follows the official AgentChat model-client and `AssistantAgent.run` flow. The Semantic Kernel example uses `ChatCompletionAgent.get_response`. No endpoint sends messages or changes case records. A provider timeout, quota limit, or other provider error returns HTTP 503 with `status: provider_unavailable`, `humanDecisionRequired: true`, and `toolsExecuted: false`; the provider error itself is not exposed. Verify with synthetic text only.
