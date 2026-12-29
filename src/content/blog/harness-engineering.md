---
title: "Harness Engineering, Simply"
date: 2026-12-29
category: technical
description: "A model decides what to try. The harness decides what is allowed to happen. Notes from building a small one."
tags: ["ai", "agents", "engineering"]
---

An AI model can only produce text. It cannot read your files or run a command by itself. Something has to do that for it, and that something is the harness.

The model decides what to try. The harness decides what is allowed to happen.

## The smallest agent

```python
while True:
    response = model(messages, tools)
    if not response.tool_calls:
        break
    for call in response.tool_calls:
        messages.append(run(call))
```

This works in a demo. Then the questions start. What if the model wants to delete a file? What if it repeats the same failing call again and again? What if the conversation gets too long?

Answering them is harness engineering.

## What a harness does

**Limits.** Every run has a maximum number of turns, tokens and seconds. If the model repeats the exact same call, mine warns it at the third time and stops at the fifth.

**Permissions.** Reading is allowed. Writing and running commands need a yes from a human. If nobody is there to ask, the answer is no.

**A sandbox.** File tools only work inside one folder. This is checked in code. Asking the model nicely in the prompt is not enough.

**Errors the model can read.** A failed tool does not crash the run. The error goes back to the model, so it can try something else.

**Memory and context.** Old tool output gets shortened so the conversation fits. Useful notes are saved for the next run.

**Traces.** Every step is written down. When something strange happens, you can see exactly what the agent did.

## The part where it failed

I ran my harness with a small local model, llama3.2. The task was to read `notes.txt` and write a one-line summary to `summary.txt`.

The run finished without errors. The file said:

```
Summary of notes.txt
```

The model had asked to write the file at the same moment it asked to read the notes, so it wrote before it had seen anything. Then it told me it had written a good summary.

A harness cannot make a model smart. It can make mistakes limited and visible. And it taught me to check the file, not the model's claim about the file.

## Try it

My harness is plain Python with no framework: [agent-harness](https://github.com/prasadf18/agent-harness). Start with `loop.py`.
