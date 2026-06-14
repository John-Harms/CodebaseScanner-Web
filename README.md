# Codebase Scanner (Web Edition)

A local developer tool designed to package entire directories of source code into a clean, token-optimized Markdown snapshot.

---

Modern Large Language Models (LLMs) and coding agents offer massive context windows capable of reasoning over complex, multi-file codebases.

However, in large codebases with dozens of directories and subdirectories, feeding the entire root directory to an agent (or letting it search freely) presents a major bottleneck: **discovery wandering**. Because the agent doesn't know where to look, it has to use tools (like grep, file listings, and semantic searches) to explore your project directory by directory. This discovery loop is slow, prone to reading irrelevant or outdated code, and wastes thousands of tokens on exploratory file reads.

### The Solution: Human-Guided Context Selection

As the developer, you already have the mental map of your codebase. You know exactly which modules, helper files, configurations, and features are relevant to the feature you are implementing or the bug you are fixing.

**Codebase Scanner** leverages this:

- Instead of letting an agent wander or manually copy-pasting code, you use the **Interactive Tree Explorer** to select exactly the relevant files and subdirectories for your current task.
- The application packages your chosen context and project structure into a single, clean Markdown snapshot (`CodebaseContext.md`) with estimated token counts updated in real time.
- You hand the compiled snapshot directly to the LLM or coding agent on launch. By bypassing the exploration phase entirely, you save substantial token costs, reduce API latency, and ensure the model has the exact context it needs to generate high-quality code.

---

## Key Concepts & Terminology

If you are new to the codebase scanner, here is a quick guide to how it works:

### 1. Codebase Tree Explorer

A visual representation of your selected directory. Unlike a normal file manager, it displays the estimated **Token Count** for each file and folder. As you toggle checkboxes, these counts update recursively up the folder tree, letting you see exactly which folders are consuming your token budget before you run a scan.

### 2. Scan Rules & The `.scanIgnore` File

- **What it is**: Similar to a `.gitignore` file in Git, a `.scanIgnore` file contains a list of file paths or glob patterns (e.g., `*.log`, `dist/`) that should be skipped when scanning.
- **How to use it**: Instead of writing ignore patterns manually, you can check the checkbox in the **Scan Rule** column of the tree view. Checking a file or folder automatically writes it to the `.scanIgnore` file on disk.

### 3. Tree Blacklist

Checking a box in the **Tree Blacklist** column completely hides that directory from the _printed text outline_ of the directory structure generated at the top of the output Markdown file. This keeps the output outline clean and focused on your active code sections.

### 4. Filter Modes (Blacklist vs. Whitelist)

- **Blacklist Mode (Default)**: Scans every file in the directory _except_ the ones you have explicitly ignored using Scan Rules.
- **Whitelist Mode**: Scans _nothing_ by default. Only files and folders that you explicitly check in the tree view will be included in the final snapshot.

---

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (version 16 or newer recommended)

### Installation

1. Clone or download this repository.
2. Navigate to the `web-scanner` directory:
   ```bash
   cd web-scanner
   ```
3. Install the dependencies:
   ```bash
   npm install
   ```

### Running the Application

To start the local web server:

```bash
npm run dev
```

Open your web browser and go to:
`http://localhost:3000`

### Running the Tests

Verify the rule parsing, file filtering, and scanner algorithms by running:

```bash
npm test
```

---

## Workflow Guide

1.  **Select Directory**: Browse and select the project root folder you want to scan.
2.  **Verify or Create Ignore File**: If your directory doesn't have a `.scanIgnore` file, a banner will appear in the sidebar. Click **Create File** to initialize one.
3.  **Refine Rules**: Use the Tree Explorer to uncheck folders (like build/temp folders) or specific files. Watch the token counts dynamically adjust.
4.  **Run Scan**: Click the **Run Scan** button in the footer.
5.  **Edit & Export**: A modal will open showing the raw Markdown. You can edit the text directly in the browser window to insert specific prompts or remove sections, then click **Copy to Clipboard** or **Download Markdown**.
