const fs = require('fs');
const path = require('path');

const SECTIONS = ['Files', 'Folders', 'TreeBlacklist'];

/**
 * Resolves directory paths to point to a .scanIgnore file inside them.
 * If the path is a file or does not exist yet, returns it untouched.
 *
 * @param {string} ignoreFilePath
 * @returns {string}
 */
function resolveRulesPath(ignoreFilePath) {
  if (!ignoreFilePath) return ignoreFilePath;
  try {
    const resolved = path.resolve(ignoreFilePath);
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
      return path.join(resolved, '.scanIgnore');
    }
  } catch (err) {
    // Ignore error (e.g. path does not exist)
  }
  return ignoreFilePath;
}

/**
 * Loads rules from an INI-style .scanIgnore file.
 * Returns absolute paths resolved relative to the folder containing the ignore file.
 *
 * @param {string} ignoreFilePath
 * @returns {{files: string[], folders: string[], treeBlacklist: string[]}}
 */
function loadIgnoreRules(ignoreFilePath) {
  const absFiles = [];
  const absFolders = [];
  const absTreeBlacklist = [];

  ignoreFilePath = resolveRulesPath(ignoreFilePath);

  if (!ignoreFilePath || !fs.existsSync(ignoreFilePath)) {
    return {
      files: absFiles,
      folders: absFolders,
      treeBlacklist: absTreeBlacklist,
    };
  }

  const baseDir = path.dirname(path.resolve(ignoreFilePath));

  try {
    const content = fs.readFileSync(ignoreFilePath, 'utf-8');
    const lines = content.split(/\r?\n/);
    let currentSection = null;

    for (let line of lines) {
      line = line.trim();
      
      // Skip comments and empty lines
      if (!line || line.startsWith('#') || line.startsWith(';')) {
        continue;
      }

      // Check section headers
      const sectionMatch = line.match(/^\[(.*?)\]$/);
      if (sectionMatch) {
        const sec = sectionMatch[1].trim();
        if (SECTIONS.includes(sec)) {
          currentSection = sec;
        } else {
          currentSection = null;
        }
        continue;
      }

      if (!currentSection) {
        continue;
      }

      // Strip trailing '=' or values if present (standard INI option parser behavior)
      const eqIdx = line.indexOf('=');
      let relPath = eqIdx !== -1 ? line.substring(0, eqIdx).trim() : line;

      if (!relPath) continue;

      // Resolve relative path to absolute
      const absPath = path.normalize(path.join(baseDir, relPath));

      if (currentSection === 'Files') {
        if (!absFiles.includes(absPath)) absFiles.push(absPath);
      } else if (currentSection === 'Folders') {
        if (!absFolders.includes(absPath)) absFolders.push(absPath);
      } else if (currentSection === 'TreeBlacklist') {
        if (!absTreeBlacklist.includes(absPath)) absTreeBlacklist.push(absPath);
      }
    }
  } catch (err) {
    console.error(`Error loading or parsing ignore file '${ignoreFilePath}':`, err);
    throw err;
  }

  absFiles.sort();
  absFolders.sort();
  absTreeBlacklist.sort();

  return {
    files: absFiles,
    folders: absFolders,
    treeBlacklist: absTreeBlacklist,
  };
}

/**
 * Saves rules to an INI-style .scanIgnore file, converting paths to relative format.
 *
 * @param {string} ignoreFilePath
 * @param {string[]} ignoreFiles
 * @param {string[]} ignoreFolders
 * @param {string[]} treeBlacklist
 */
function saveIgnoreRules(ignoreFilePath, ignoreFiles, ignoreFolders, treeBlacklist) {
  ignoreFilePath = resolveRulesPath(ignoreFilePath);
  if (!ignoreFilePath) {
    throw new Error('Cannot save ignore rules: No file path specified.');
  }

  const baseDir = path.dirname(path.resolve(ignoreFilePath));

  function makeRelative(absPath) {
    try {
      return path.relative(baseDir, absPath);
    } catch (e) {
      return absPath;
    }
  }

  try {
    const parentDir = path.dirname(ignoreFilePath);
    if (parentDir && !fs.existsSync(parentDir)) {
      fs.mkdirSync(parentDir, { recursive: true });
    }

    const lines = [];

    lines.push('[Files]');
    for (const f of [...ignoreFiles].sort()) {
      lines.push(`${makeRelative(f)} =`);
    }
    lines.push('');

    lines.push('[Folders]');
    for (const f of [...ignoreFolders].sort()) {
      lines.push(`${makeRelative(f)} =`);
    }
    lines.push('');

    lines.push('[TreeBlacklist]');
    for (const f of [...treeBlacklist].sort()) {
      lines.push(`${makeRelative(f)} =`);
    }
    lines.push('');

    fs.writeFileSync(ignoreFilePath, lines.join('\n'), 'utf-8');
  } catch (err) {
    console.error(`Error saving ignore file '${ignoreFilePath}':`, err);
    throw err;
  }
}

/**
 * Creates an empty INI skeleton .scanIgnore file.
 *
 * @param {string} filepath
 * @returns {boolean}
 */
function createEmptyFile(filepath) {
  filepath = resolveRulesPath(filepath);
  try {
    const parentDir = path.dirname(filepath);
    if (parentDir && !fs.existsSync(parentDir)) {
      fs.mkdirSync(parentDir, { recursive: true });
    }

    const content = `[Files]\n\n[Folders]\n\n[TreeBlacklist]\n\n`;
    fs.writeFileSync(filepath, content, 'utf-8');
    return true;
  } catch (err) {
    console.error(`Error creating empty .scanIgnore '${filepath}':`, err);
    throw err;
  }
}

module.exports = {
  loadIgnoreRules,
  saveIgnoreRules,
  createEmptyFile,
  resolveRulesPath,
};
