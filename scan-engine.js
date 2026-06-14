const fs = require('fs');
const fsPromises = require('fs').promises;
const path = require('path');
const { getEncoding } = require('js-tiktoken');
const config = require('./config');

// Initialize Tokenizer
let encoder = null;
try {
  encoder = getEncoding('cl100k_base');
} catch (err) {
  console.error('Failed to load js-tiktoken encoder. Token count will fallback to 0.', err);
}

const TREE_TOKENS_PER_ENTRY = 6; // Heuristic matching Python's version

/**
 * Gets markdown language hint for file extension.
 * @param {string} filename 
 * @returns {string}
 */
function getLanguageHint(filename) {
  const ext = path.extname(filename).toLowerCase();
  return config.LANG_MAP[ext] || '';
}

/**
 * Heuristically determines if a file is a text/code file.
 * @param {string} filename 
 * @returns {boolean}
 */
function isTextFile(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (config.LANG_MAP[ext]) {
    return true;
  }

  const basename = path.basename(filename).toLowerCase();
  const textBasenames = new Set([
    'makefile', 'dockerfile', 'license', 'readme', 'gemfile', 'pipfile',
    'procfile', 'pyproject.toml', 'poetry.lock', 'package.json', 'tsconfig.json',
    '.gitignore', '.gitattributes', '.env', '.editorconfig', '.scanignore',
    '.scanignore.defaults'
  ]);

  if (textBasenames.has(basename)) {
    return true;
  }

  const textExtensions = new Set([
    '.toml', '.ini', '.conf', '.cfg', '.csv', '.log', '.bat', '.cmd', '.ps1',
    '.gradle', '.properties', '.lock'
  ]);

  if (textExtensions.has(ext)) {
    return true;
  }

  return false;
}

/**
 * Count tokens in a file.
 * @param {string} filepath 
 * @returns {number}
 */
function countTokensForFile(filepath) {
  if (!encoder || !filepath) return 0;
  try {
    const stat = fs.statSync(filepath);
    if (!stat.isFile()) {
      return 0;
    }
    const text = fs.readFileSync(filepath, 'utf-8');
    return encoder.encode(text).length;
  } catch (err) {
    return 0;
  }
}

/**
 * Estimate tokens for rendering the directory tree.
 * @param {string} scanDir 
 * @param {string[]} treeBlacklist 
 * @returns {number}
 */
function estimateTreeTokens(scanDir, treeBlacklist) {
  if (!encoder) return 0;
  const normBlacklist = new Set((treeBlacklist || []).map(p => path.normalize(p)));
  let count = 0;

  function walk(currentDir) {
    const normalizedDir = path.normalize(currentDir);
    if (normBlacklist.has(normalizedDir)) return;

    try {
      const entries = fs.readdirSync(normalizedDir, { withFileTypes: true });
      for (const entry of entries) {
        const itemPath = path.normalize(path.join(normalizedDir, entry.name));
        if (entry.isDirectory()) {
          count += TREE_TOKENS_PER_ENTRY;
          walk(itemPath);
        } else if (entry.isFile()) {
          count += TREE_TOKENS_PER_ENTRY;
        }
      }
    } catch (err) {
      // Catch read errors silently for estimation
    }
  }

  walk(scanDir);
  return count;
}

/**
 * Generates ASCII tree representation of a directory.
 * @param {string} startPath 
 * @param {string[]} treeBlacklist 
 * @param {string} prefix 
 * @param {boolean} isLast 
 * @returns {string}
 */
function generateDirectoryTreeText(startPath, treeBlacklist, prefix = '', isLast = true) {
  let treeString = '';
  const normalizedStartPath = path.normalize(startPath);
  const normBlacklist = (treeBlacklist || []).map(p => path.normalize(p));

  if (normBlacklist.includes(normalizedStartPath)) {
    return '';
  }

  treeString += prefix;
  if (isLast) {
    treeString += '└── ';
    prefix += '    ';
  } else {
    treeString += '├── ';
    prefix += '│   ';
  }

  treeString += path.basename(normalizedStartPath) + '/\n';

  let entries = [];
  try {
    entries = fs.readdirSync(normalizedStartPath, { withFileTypes: true });
    entries.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  } catch (err) {
    entries = [];
  }

  const count = entries.length;
  for (let i = 0; i < count; i++) {
    const entry = entries[i];
    const isLastEntry = (i === count - 1);
    const itemPath = path.normalize(path.join(normalizedStartPath, entry.name));

    if (entry.isDirectory()) {
      treeString += generateDirectoryTreeText(itemPath, treeBlacklist, prefix, isLastEntry);
    } else {
      treeString += prefix;
      if (isLastEntry) {
        treeString += '└── ';
      } else {
        treeString += '├── ';
      }
      treeString += entry.name + '\n';
    }
  }

  return treeString;
}

/**
 * Converts a glob pattern to a RegExp.
 * @param {string} pattern 
 * @returns {boolean}
 */
function fnmatch(filename, pattern) {
  const regexStr = '^' + pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&') // Escape regex special chars
    .replace(/\*/g, '.*')                 // Convert * to .*
    .replace(/\?/g, '.')                  // Convert ? to .
    + '$';
  const regex = new RegExp(regexStr, 'i');
  return regex.test(filename);
}

/**
 * Decides whether to process a file or folder.
 * @returns {boolean}
 */
function shouldProcessItem(itemPath, isFile, rulesFiles, rulesFolders, filterMode,
                           whitelistedParentFolders, treeBlacklist = null, defaultIgnorePatterns = null) {
  const normalizedItemPath = path.normalize(itemPath);
  const itemName = path.basename(normalizedItemPath);

  // 1. Check tree blacklist and default ignore patterns as absolute overrides
  if (treeBlacklist && treeBlacklist.includes(normalizedItemPath)) {
    return false;
  }

  if (defaultIgnorePatterns) {
    const patterns = defaultIgnorePatterns[isFile ? 'file' : 'folder'] || [];
    if (patterns.some(p => fnmatch(itemName, p))) {
      return false;
    }
  }

  // 2. Check filter rules
  if (filterMode === config.FILTER_BLACKLIST) {
    if (isFile) {
      if (rulesFiles.includes(normalizedItemPath)) {
        return false;
      }
      for (const folderRule of rulesFolders) {
        if (normalizedItemPath.startsWith(folderRule + path.sep)) {
          return false;
        }
      }
    } else {
      if (rulesFolders.includes(normalizedItemPath)) {
        return false;
      }
      for (const folderRule of rulesFolders) {
        if (normalizedItemPath.startsWith(folderRule + path.sep)) {
          return false;
        }
      }
    }
    return true;
  } else if (filterMode === config.FILTER_WHITELIST) {
    for (const whitelistedFolderPath of whitelistedParentFolders) {
      if (normalizedItemPath.startsWith(whitelistedFolderPath + path.sep) || normalizedItemPath === whitelistedFolderPath) {
        return true;
      }
    }
    if (isFile) {
      return rulesFiles.includes(normalizedItemPath);
    } else {
      return rulesFolders.includes(normalizedItemPath);
    }
  }

  console.warn(`Warning: Unknown filter mode '${filterMode}'.`);
  return true;
}

/**
 * Walks directory and appends code snapshot contents to writeStream.
 * @returns {Promise<boolean>}
 */
async function processDirectory(directory, writeStream, rulesFiles, rulesFolders, filterMode,
                                treeBlacklist = null, defaultIgnorePatterns = null,
                                level = 0, statusCallback = null, whitelistedAncestorFolders = null,
                                state = { fileCount: 0 }) {
  const headingLevel = level + 2;
  const headingPrefix = '#'.repeat(headingLevel);
  let contentWrittenForThisBranch = false;
  const normalizedDirectory = path.normalize(directory);

  const currentWhitelistedAncestors = whitelistedAncestorFolders ? [...whitelistedAncestorFolders] : [];
  if (filterMode === config.FILTER_WHITELIST && rulesFolders.includes(normalizedDirectory)) {
    if (!currentWhitelistedAncestors.includes(normalizedDirectory)) {
      currentWhitelistedAncestors.push(normalizedDirectory);
    }
  }

  if (statusCallback) {
    statusCallback(`Processing: ${normalizedDirectory}`);
  }

  let items = [];
  try {
    items = await fsPromises.readdir(normalizedDirectory);
  } catch (e) {
    let isDirInWhitelistedScope = false;
    if (filterMode === config.FILTER_WHITELIST) {
      if (rulesFolders.includes(normalizedDirectory)) {
        isDirInWhitelistedScope = true;
      } else {
        for (const wfAncestor of (whitelistedAncestorFolders || [])) {
          if (normalizedDirectory.startsWith(wfAncestor + path.sep)) {
            isDirInWhitelistedScope = true;
            break;
          }
        }
      }
    }

    if (filterMode === config.FILTER_BLACKLIST || isDirInWhitelistedScope) {
      writeStream.write(`${headingPrefix} Error Reading Directory\n\n`);
      writeStream.write(`**Path:** \`${normalizedDirectory}\`\n\n`);
      writeStream.write(`**Error:** \`${e.message || e}\`\n\n`);
      contentWrittenForThisBranch = true;
    }
    if (statusCallback) {
      statusCallback(`Error reading: ${normalizedDirectory} - ${e.message || e}`);
    }
    return contentWrittenForThisBranch;
  }

  const filesToOutput = [];
  const dirsToRecurseInfo = [];

  for (const itemName of items) {
    const itemPath = path.join(normalizedDirectory, itemName);
    const normalizedItemPath = path.normalize(itemPath);

    let isFile = false;
    try {
      const stat = await fsPromises.stat(normalizedItemPath);
      isFile = stat.isFile();
    } catch (err) {
      continue;
    }

    const shouldProcess = shouldProcessItem(
      normalizedItemPath,
      isFile,
      rulesFiles,
      rulesFolders,
      filterMode,
      currentWhitelistedAncestors,
      treeBlacklist,
      defaultIgnorePatterns
    );

    if (shouldProcess) {
      if (isFile) {
        filesToOutput.push(itemName);
      } else {
        dirsToRecurseInfo.push({
          name: itemName,
          path: normalizedItemPath,
          ancestors: [...currentWhitelistedAncestors]
        });
      }
    } else if (filterMode === config.FILTER_WHITELIST && !isFile) {
      // Verify if sub-folder can contain whitelisted files
      if (treeBlacklist && treeBlacklist.includes(normalizedItemPath)) {
        continue;
      }
      if (defaultIgnorePatterns) {
        const folderPatterns = defaultIgnorePatterns.folder || [];
        if (folderPatterns.some(p => fnmatch(itemName, p))) {
          continue;
        }
      }

      let canContainWhitelisted = false;
      for (const rfPath of rulesFiles) {
        if (rfPath.startsWith(normalizedItemPath + path.sep)) {
          canContainWhitelisted = true;
          break;
        }
      }
      if (!canContainWhitelisted) {
        for (const rfoPath of rulesFolders) {
          if (rfoPath === normalizedItemPath || rfoPath.startsWith(normalizedItemPath + path.sep)) {
            canContainWhitelisted = true;
            break;
          }
        }
      }

      if (canContainWhitelisted) {
        dirsToRecurseInfo.push({
          name: itemName,
          path: normalizedItemPath,
          ancestors: [...currentWhitelistedAncestors]
        });
      }
    }
  }

  filesToOutput.sort();
  dirsToRecurseInfo.sort((a, b) => a.name.localeCompare(b.name));

  const processedSubdirsWithContent = [];
  for (const dirInfo of dirsToRecurseInfo) {
    const nextLevelAncestors = [...dirInfo.ancestors];
    if (filterMode === config.FILTER_WHITELIST && rulesFolders.includes(dirInfo.path)) {
      if (!nextLevelAncestors.includes(dirInfo.path)) {
        nextLevelAncestors.push(dirInfo.path);
      }
    }

    const subContentWritten = await processDirectory(
      dirInfo.path,
      writeStream,
      rulesFiles,
      rulesFolders,
      filterMode,
      treeBlacklist,
      defaultIgnorePatterns,
      level + 1,
      statusCallback,
      nextLevelAncestors,
      state
    );

    if (subContentWritten) {
      contentWrittenForThisBranch = true;
      processedSubdirsWithContent.push(dirInfo.name);
    }
  }

  let shouldWriteHeader = false;
  let isCurrentDirInWhitelistedScope = false;
  if (filterMode === config.FILTER_WHITELIST) {
    if (rulesFolders.includes(normalizedDirectory)) {
      isCurrentDirInWhitelistedScope = true;
    } else {
      for (const wfAncestor of (whitelistedAncestorFolders || [])) {
        if (normalizedDirectory.startsWith(wfAncestor + path.sep)) {
          isCurrentDirInWhitelistedScope = true;
          break;
        }
      }
    }
  }

  if (filterMode === config.FILTER_BLACKLIST) {
    if (filesToOutput.length > 0 || processedSubdirsWithContent.length > 0 || (items.length === 0 && level === 0)) {
      shouldWriteHeader = true;
    }
  } else if (filterMode === config.FILTER_WHITELIST) {
    if (isCurrentDirInWhitelistedScope && (filesToOutput.length > 0 || processedSubdirsWithContent.length > 0 || items.length === 0)) {
      shouldWriteHeader = true;
    } else if (filesToOutput.length > 0 || processedSubdirsWithContent.length > 0) {
      shouldWriteHeader = true;
    }
  }

  if (!shouldWriteHeader) {
    return contentWrittenForThisBranch;
  }

  writeStream.write(`${headingPrefix} Directory: ${path.basename(normalizedDirectory)}\n\n`);
  writeStream.write(`**Path:** \`${normalizedDirectory}\`\n\n`);
  contentWrittenForThisBranch = true;

  if (filesToOutput.length > 0) {
    const fileHeadingPrefix = '#'.repeat(headingLevel + 1);
    writeStream.write(`${fileHeadingPrefix} Files\n\n`);

    for (const filename of filesToOutput) {
      const filepath = path.normalize(path.join(normalizedDirectory, filename));
      writeStream.write(`**File:** \`${filename}\`\n`);
      state.fileCount++;

      if (!isTextFile(filename)) {
        writeStream.write('*(Binary or non-text file content omitted)*\n\n');
        continue;
      }

      const langHint = getLanguageHint(filename);
      try {
        const fileContent = await fsPromises.readFile(filepath, 'utf-8');
        writeStream.write(`\`\`\`${langHint}\n`);
        writeStream.write(fileContent);
        writeStream.write('\n```\n\n');
      } catch (err) {
        writeStream.write(`**Error reading file:** \`${err.message || err}\`\n\n`);
        if (statusCallback) {
          statusCallback(`Error reading file: ${filepath} - ${err.message || err}`);
        }
      }
    }
  } else if (items.length === 0 && processedSubdirsWithContent.length === 0) {
    if (filterMode === config.FILTER_BLACKLIST || (filterMode === config.FILTER_WHITELIST && isCurrentDirInWhitelistedScope)) {
      writeStream.write('*This folder is empty or all its contents were excluded/not included by rules.*\n\n');
    }
  }

  return contentWrittenForThisBranch;
}

module.exports = {
  getLanguageHint,
  isTextFile,
  countTokensForFile,
  estimateTreeTokens,
  generateDirectoryTreeText,
  shouldProcessItem,
  processDirectory,
  fnmatch,
};
