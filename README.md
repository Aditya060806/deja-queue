# Déjà Queue

A resilient parent-worker message processing queue demonstrating exact-once delivery semantics, idempotency, and durable local ledger persistence using Node.js built-in `node:sqlite` (`DatabaseSync`) and child process IPC (`node:child_process.fork`).

## Requirements & Architecture
- Node.js 24+ (`node:sqlite` built-in database).
- TypeScript with `compilerOptions.types = ["node"]`.
- Independent parent-owned persistent receiver ledger (`ReceiverLedger`).
- Real child process worker (`child_process.fork` with `execArgv ["--import", "tsx"]`).
- IPC messaging for job submission, commit request, barrier synchronization, and graceful termination.

## Commands

### Run Tests
```bash
npm test
```
Expected output: T01 and T03 tests pass successfully.

### Run Reproduction Script
```bash
npm run reproduce
```
Expected output: Prints actual invoice count (`Reproduction invoice count: 1`).

### Type Check
```bash
npm run typecheck
```


## First Milestone Implementation

This repository contains the first milestone implementation for Déjà Queue, a Night Shift hackathon entry.

### Setup and Requirements
- Node.js 22.18+ and npm installed.
- Dependencies are pre-installed.

### Commands

- **Run Tests**:
  ```powershell
  npm test
  ```
- **Run Typecheck**:
  ```powershell
  npm run typecheck
  ```
- **Run Faulty Reproduction / Regression Assertion**:
  ```powershell
  npm run reproduce
  ```

### Disclosure
- Planning assistance came from OpenAI Codex.
- Setup assistance came from Kiro.
- Primary development by Tirion.
- License: MIT.
