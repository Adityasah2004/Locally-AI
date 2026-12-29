# The numbers on the website

Our own test on one laptop, on 29 December 2026. `results.json` has every question, both answers and the speed of each run.

- **Quiz**: `questions.py` makes 60 questions with a fixed seed. Each was asked once, in a new chat, in Locally AI (development version of 29 December 2026) and in Ollama with the same model file, no system prompt, thinking off and an 8,192-token context. `score.py` marks both the same way.
- The marking was changed twice after the first look at the answers, for both programs: dates in an answer no longer count as numbers, and "days between" may include both end days. The second change gave the plain chat four more points.
- One miss in Locally AI ("What is 15% of 1628?") was a fault in the app, which looked the number up as a year. It was fixed afterwards. The score is from before the fix.
- **Speed**: four stories of 300 tokens in each program, then the same again in the opposite order. Ollama ran with its own settings apart from the context size, and put 30% of the model on the processor.
