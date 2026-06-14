const express = require('express');
const path = require('path');
const fs = require('fs');
const fsPromises = require('fs').promises;
const os = require('os');
const config = require('./config');
const ruleManager = require('./rule-manager');
const scanEngine = require('./scan-engine');

const app = express();
const PORT = process.env.PORT || 3000;

// Ensure scratch directory exists for temporary scans
const scratchDir = path.join(__dirname, 'scratch');
if (!fs.existsSync(scratchDir)) {
  fs.mkdirSync(scratchDir, { recursive: true });
}

// Set up templating and static files
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

// Request logging middleware
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    console.log(`[Server] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${duration}ms)`);
  });
  next();
});

// Load profiles from shared config path
function loadProfiles() {
  if (fs.existsSync(config.PROFILES_PATH)) {
    try {
      const data = JSON.parse(fs.readFileSync(config.PROFILES_PATH, 'utf-8'));
      const profiles = data.profiles || {};
      for (const name in profiles) {
        if (!profiles[name].directory_tree_blacklist) {
          profiles[name].directory_tree_blacklist = [];
        }
        if (profiles[name].generate_directory_tree === undefined) {
          profiles[name].generate_directory_tree = true;
        }
      }
      return {
        profiles,
        lastActive: data.last_active_profile_name || null
      };
    } catch (err) {
      console.error('Error loading profiles:', err);
    }
  }
  return { profiles: {}, lastActive: null };
}

// Save profiles to shared config path
function saveProfiles(profiles, lastActiveProfileName) {
  try {
    const parentDir = path.dirname(config.PROFILES_PATH);
    if (!fs.existsSync(parentDir)) {
      fs.mkdirSync(parentDir, { recursive: true });
    }
    fs.writeFileSync(
      config.PROFILES_PATH,
      JSON.stringify({ profiles, last_active_profile_name: lastActiveProfileName }, null, 4),
      'utf-8'
    );
  } catch (err) {
    console.error('Error saving profiles:', err);
    throw err;
  }
}

// Load default ignore patterns
function loadDefaultIgnorePatterns() {
  const defaultsPath = path.join(__dirname, '..', '.scanIgnore.defaults');
  const result = { file: [], folder: [] };
  if (!fs.existsSync(defaultsPath)) return result;

  try {
    const content = fs.readFileSync(defaultsPath, 'utf-8');
    const lines = content.split(/\r?\n/);
    for (let line of lines) {
      line = line.trim();
      if (!line || line.startsWith('#')) continue;

      if (line.toLowerCase().startsWith('file:')) {
        result.file.push(line.substring(5).trim());
      } else if (line.toLowerCase().startsWith('folder:')) {
        result.folder.push(line.substring(7).trim());
      }
    }
  } catch (err) {
    console.error('Error loading default ignore patterns:', err);
  }
  return result;
}

// --- Routes ---

// Main dashboard view
app.get('/', (req, res) => {
  const profileData = loadProfiles();
  res.render('index', {
    profiles: profileData.profiles,
    lastActiveProfileName: profileData.lastActive,
    downloadsFolder: config.getDownloadsFolder(),
    defaultIgnorePath: path.resolve(path.join(__dirname, '..', '.scanIgnore.defaults'))
  });
});

// GET Profiles
app.get('/api/profiles', (req, res) => {
  res.json(loadProfiles());
});

// POST Save Profiles
app.post('/api/profiles', (req, res) => {
  const { profiles, lastActive } = req.body;
  try {
    saveProfiles(profiles, lastActive);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET ignore rules for a profile path
app.get('/api/rules', (req, res) => {
  const { filepath } = req.query;
  if (!filepath) {
    return res.status(400).json({ error: 'File path parameter is required.' });
  }
  try {
    const resolved = ruleManager.resolveRulesPath(filepath);
    const exists = fs.existsSync(resolved) && fs.statSync(resolved).isFile();
    const rules = ruleManager.loadIgnoreRules(resolved);
    res.json({
      ...rules,
      exists
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST Save ignore rules
app.post('/api/rules', (req, res) => {
  const { filepath, files, folders, treeBlacklist } = req.body;
  if (!filepath) {
    return res.status(400).json({ error: 'File path is required.' });
  }
  try {
    const resolved = ruleManager.resolveRulesPath(filepath);
    if (fs.existsSync(resolved)) {
      const stat = fs.statSync(resolved);
      if (stat.isDirectory()) {
        return res.status(400).json({ error: 'Ignore rules filepath cannot be a directory.' });
      }
    }
    ruleManager.saveIgnoreRules(resolved, files || [], folders || [], treeBlacklist || []);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST Create empty rules file
app.post('/api/rules/create', (req, res) => {
  const { filepath } = req.body;
  if (!filepath) {
    return res.status(400).json({ error: 'File path is required.' });
  }
  try {
    const resolved = ruleManager.resolveRulesPath(filepath);
    if (fs.existsSync(resolved)) {
      const stat = fs.statSync(resolved);
      if (stat.isDirectory()) {
        return res.status(400).json({ error: 'Path points to an existing directory.' });
      }
    }
    ruleManager.createEmptyFile(resolved);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET Default ignore patterns (parsed)
app.get('/api/rules/defaults', (req, res) => {
  try {
    const defaults = loadDefaultIgnorePatterns();
    res.json(defaults);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Local file browser API
app.get('/api/browse', async (req, res) => {
  let currentPath = req.query.path || os.homedir();
  
  // Support relative paths from the workspace root
  if (currentPath.startsWith('.')) {
    currentPath = path.resolve(path.join(__dirname, '..', currentPath));
  } else {
    currentPath = path.resolve(currentPath);
  }

  // Fallback to homedir if path does not exist on local filesystem
  if (!fs.existsSync(currentPath)) {
    console.log(`[Browse] Path not found: "${currentPath}". Falling back to homedir.`);
    currentPath = os.homedir();
  }

  try {
    const stat = await fsPromises.stat(currentPath);
    if (!stat.isDirectory()) {
      return res.status(400).json({ error: 'Not a directory' });
    }

    const items = await fsPromises.readdir(currentPath, { withFileTypes: true });
    const entries = [];

    for (const item of items) {
      const itemPath = path.join(currentPath, item.name);
      entries.push({
        name: item.name,
        isDirectory: item.isDirectory(),
        path: itemPath
      });
    }

    // Sort: directories first, then files
    entries.sort((a, b) => {
      if (a.isDirectory && !b.isDirectory) return -1;
      if (!a.isDirectory && b.isDirectory) return 1;
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    });

    const parentPath = currentPath === path.parse(currentPath).root ? null : path.dirname(currentPath);

    res.json({
      currentPath,
      parentPath,
      entries
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Recursively build file/folder JSON representation for the tree explorer UI
async function getTreeNodes(dir, rulesFiles, rulesFolders, filterMode, currentWhitelisted, treeBlacklist, defaultIgnorePatterns, state = { fileCount: 0 }) {
  const normalizedDir = path.normalize(dir);
  const name = path.basename(normalizedDir) || normalizedDir;
  
  const node = {
    name,
    path: normalizedDir,
    isDirectory: true,
    isBlacklisted: treeBlacklist.includes(normalizedDir),
    isRuleApplied: rulesFolders.includes(normalizedDir),
    tokens: 0,
    children: []
  };

  try {
    const entries = await fsPromises.readdir(normalizedDir, { withFileTypes: true });
    
    // Safety check to prevent blocking on massive folders
    if (entries.length > 500) {
      node.isLarge = true;
      node.tokens = 0;
      return node;
    }

    for (const entry of entries) {
      const itemPath = path.normalize(path.join(normalizedDir, entry.name));
      const isFile = entry.isFile();
      const isDir = entry.isDirectory();

      // Check if folder is in tree blacklist
      if (isDir && treeBlacklist.includes(itemPath)) {
        node.children.push({
          name: entry.name,
          path: itemPath,
          isDirectory: true,
          isBlacklisted: true,
          isRuleApplied: rulesFolders.includes(itemPath),
          tokens: 0,
          children: []
        });
        continue;
      }

      // Check default ignore patterns
      const folderPatterns = defaultIgnorePatterns.folder || [];
      const filePatterns = defaultIgnorePatterns.file || [];
      if (isDir && folderPatterns.some(p => scanEngine.fnmatch(entry.name, p))) {
        continue; // Skip rendering
      }
      if (isFile && filePatterns.some(p => scanEngine.fnmatch(entry.name, p))) {
        continue; // Skip rendering
      }

      if (isDir) {
        const nextWhitelisted = [...currentWhitelisted];
        if (filterMode === config.FILTER_WHITELIST && rulesFolders.includes(itemPath)) {
          if (!nextWhitelisted.includes(itemPath)) {
            nextWhitelisted.push(itemPath);
          }
        }
        const childNode = await getTreeNodes(
          itemPath,
          rulesFiles,
          rulesFolders,
          filterMode,
          nextWhitelisted,
          treeBlacklist,
          defaultIgnorePatterns,
          state
        );
        node.children.push(childNode);
        node.tokens += childNode.tokens; // Propagate token counts up the tree
      } else if (isFile) {
        state.fileCount++;
        let fileTokens = 0;

        if (scanEngine.isTextFile(entry.name)) {
          try {
            const stat = await fsPromises.stat(itemPath);
            fileTokens = Math.round(stat.size / 4); // Fast character approximation
          } catch (err) {
            fileTokens = 0;
          }
        }

        node.children.push({
          name: entry.name,
          path: itemPath,
          isDirectory: false,
          isRuleApplied: rulesFiles.includes(itemPath),
          tokens: fileTokens
        });
        node.tokens += fileTokens;
      }
    }

    // Sort children: folders first, then files alphabetically
    node.children.sort((a, b) => {
      if (a.isDirectory && !b.isDirectory) return -1;
      if (!a.isDirectory && b.isDirectory) return 1;
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    });

  } catch (err) {
    node.error = err.message || String(err);
  }

  return node;
}

// POST get directory tree configuration
app.post('/api/tree', async (req, res) => {
  const { scanDir, rulesFile, filterMode, treeBlacklist } = req.body;
  if (!scanDir || !fs.existsSync(scanDir)) {
    return res.status(400).json({ error: 'Valid scan directory is required.' });
  }

  try {
    const scanDirStat = fs.statSync(scanDir);
    if (!scanDirStat.isDirectory()) {
      return res.status(400).json({ error: 'Scan directory must be a folder.' });
    }

    let rulesFiles = [];
    let rulesFolders = [];
    const resolvedRulesFile = ruleManager.resolveRulesPath(rulesFile);
    if (resolvedRulesFile && fs.existsSync(resolvedRulesFile)) {
      const rulesFileStat = fs.statSync(resolvedRulesFile);
      if (rulesFileStat.isFile()) {
        const rules = ruleManager.loadIgnoreRules(resolvedRulesFile);
        rulesFiles = rules.files;
        rulesFolders = rules.folders;
      }
    }

    const defaultIgnorePatterns = loadDefaultIgnorePatterns();
    const currentWhitelisted = [];
    if (filterMode === config.FILTER_WHITELIST && rulesFolders.includes(path.normalize(scanDir))) {
      currentWhitelisted.push(path.normalize(scanDir));
    }

    const tree = await getTreeNodes(
      path.normalize(scanDir),
      rulesFiles,
      rulesFolders,
      filterMode || 'blacklist',
      currentWhitelisted,
      (treeBlacklist || []).map(p => path.normalize(p)),
      defaultIgnorePatterns
    );

    res.json(tree);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// SSE scan endpoint that streams progress updates
app.get('/api/scan', async (req, res) => {
  const { scanDir, rulesFile, filterMode, treeBlacklist, generateTree } = req.query;

  // Set SSE Headers
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive'
  });

  const sendProgress = (msg) => {
    res.write(`data: ${JSON.stringify({ type: 'progress', message: msg })}\n\n`);
  };

  const sendError = (errMsg) => {
    res.write(`data: ${JSON.stringify({ type: 'error', message: errMsg })}\n\n`);
    res.end();
  };

  const sendComplete = (summary) => {
    res.write(`data: ${JSON.stringify({ type: 'complete', summary })}\n\n`);
    res.end();
  };

  if (!scanDir || !fs.existsSync(scanDir)) {
    return sendError('Scan directory does not exist.');
  }

  try {
    const scanDirStat = fs.statSync(scanDir);
    if (!scanDirStat.isDirectory()) {
      return sendError('Scan directory must be a folder.');
    }

    const parsedBlacklist = treeBlacklist ? JSON.parse(treeBlacklist) : [];
    const absoluteBlacklist = parsedBlacklist.map(p => path.normalize(p));
    
    // Load rules
    let rulesFiles = [];
    let rulesFolders = [];
    const resolvedRulesFile = ruleManager.resolveRulesPath(rulesFile);
    if (resolvedRulesFile && fs.existsSync(resolvedRulesFile)) {
      const rulesFileStat = fs.statSync(resolvedRulesFile);
      if (rulesFileStat.isFile()) {
        const rules = ruleManager.loadIgnoreRules(resolvedRulesFile);
        rulesFiles = rules.files;
        rulesFolders = rules.folders;
      }
    }

    const defaultIgnorePatterns = loadDefaultIgnorePatterns();

    // Prepare Output File Writer inside our scratch workspace directory
    const resolvedSaveFile = path.join(__dirname, 'scratch', 'latest_scan.md');
    const writeStream = fs.createWriteStream(resolvedSaveFile, 'utf-8');

    sendProgress('Writing header and ignore rules metadata...');

    // 1. Write Header
    writeStream.write(`# Codebase Scan - ${path.basename(scanDir)}\n\n`);
    writeStream.write(`**Scanned Directory:** \`${scanDir}\`\n`);
    writeStream.write(`**Ignore Rules Source:** \`${rulesFile || 'None'}\`\n`);
    writeStream.write(`**Filter Mode:** \`${filterMode || 'blacklist'}\`\n\n`);

    // 2. Generate and write tree if requested
    if (generateTree === 'true') {
      sendProgress('Generating and writing directory tree...');
      writeStream.write('## Directory Tree Structure\n\n');
      writeStream.write('```\n');
      const treeText = scanEngine.generateDirectoryTreeText(scanDir, absoluteBlacklist);
      writeStream.write(treeText);
      writeStream.write('```\n\n');
    }

    writeStream.write('## Codebase Contents\n\n');

    // 3. Process directory tree recursively
    const currentWhitelisted = [];
    const normalizedScanDir = path.normalize(scanDir);
    if (filterMode === config.FILTER_WHITELIST && rulesFolders.includes(normalizedScanDir)) {
      currentWhitelisted.push(normalizedScanDir);
    }

    const scanState = { fileCount: 0 };
    await scanEngine.processDirectory(
      normalizedScanDir,
      writeStream,
      rulesFiles,
      rulesFolders,
      filterMode || 'blacklist',
      absoluteBlacklist,
      defaultIgnorePatterns,
      0,
      sendProgress,
      currentWhitelisted,
      scanState
    );

    // Close Stream
    writeStream.end();

    // Calculate Token Count after stream is closed
    sendProgress('Calculating total tokens...');
    const totalTokens = scanEngine.countTokensForFile(resolvedSaveFile);

    console.log(`[Scan] Completed scanning ${scanState.fileCount} files. Generated output of ${totalTokens} tokens.`);

    sendComplete({
      downloadUrl: '/api/scan/download',
      tokens: totalTokens,
      scannedFiles: scanState.fileCount
    });

  } catch (err) {
    console.error('[Scan] Error during scan process:', err);
    sendError(err.message || err);
  }
});

// Download endpoint for the latest scan file
app.get('/api/scan/download', (req, res) => {
  const scanFile = path.join(__dirname, 'scratch', 'latest_scan.md');
  if (fs.existsSync(scanFile)) {
    res.download(scanFile, 'CodebaseContext.md');
  } else {
    res.status(404).send('No scan file found.');
  }
});

// Plaintext raw endpoint for clipboard copy
app.get('/api/scan/raw', (req, res) => {
  const scanFile = path.join(__dirname, 'scratch', 'latest_scan.md');
  if (fs.existsSync(scanFile)) {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    fs.createReadStream(scanFile).pipe(res);
  } else {
    res.status(404).send('No scan file found.');
  }
});

// Token Estimation Endpoint
app.post('/api/scan/estimate', async (req, res) => {
  const { scanDir, rulesFile, filterMode, treeBlacklist, generateTree } = req.body;
  if (!scanDir || !fs.existsSync(scanDir)) {
    return res.status(400).json({ error: 'Valid scan directory is required.' });
  }

  try {
    const scanDirStat = fs.statSync(scanDir);
    if (!scanDirStat.isDirectory()) {
      return res.status(400).json({ error: 'Scan directory must be a folder.' });
    }

    const absoluteBlacklist = (treeBlacklist || []).map(p => path.normalize(p));
    let treeTokens = 0;
    if (generateTree) {
      treeTokens = scanEngine.estimateTreeTokens(scanDir, absoluteBlacklist);
    }

    // Load rules
    let rulesFiles = [];
    let rulesFolders = [];
    const resolvedRulesFile = ruleManager.resolveRulesPath(rulesFile);
    if (resolvedRulesFile && fs.existsSync(resolvedRulesFile)) {
      const rulesFileStat = fs.statSync(resolvedRulesFile);
      if (rulesFileStat.isFile()) {
        const rules = ruleManager.loadIgnoreRules(resolvedRulesFile);
        rulesFiles = rules.files;
        rulesFolders = rules.folders;
      }
    }

    const defaultIgnorePatterns = loadDefaultIgnorePatterns();
    let fileCount = 0;
    let ignoredFileCount = 0;
    let contentTokens = 0;

    // Fast walkthrough to count estimated scan elements
    const currentWhitelisted = [];
    const normalizedScanDir = path.normalize(scanDir);
    if (filterMode === config.FILTER_WHITELIST && rulesFolders.includes(normalizedScanDir)) {
      currentWhitelisted.push(normalizedScanDir);
    }

    async function walk(dir, whitelistedAncestors) {
      try {
        const entries = await fsPromises.readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
          const itemPath = path.join(dir, entry.name);
          const isFile = entry.isFile();

          const shouldProcess = scanEngine.shouldProcessItem(
            itemPath,
            isFile,
            rulesFiles,
            rulesFolders,
            filterMode,
            whitelistedAncestors,
            absoluteBlacklist,
            defaultIgnorePatterns
          );

          if (isFile) {
            fileCount++;
            if (shouldProcess) {
              if (scanEngine.isTextFile(entry.name)) {
                try {
                  const stat = await fsPromises.stat(itemPath);
                  contentTokens += Math.round(stat.size / 4);
                } catch (e) {
                  // Ignore files that cannot be stat-ed
                }
              }
            } else {
              ignoredFileCount++;
            }
          } else if (entry.isDirectory()) {
            const nextWhitelisted = [...whitelistedAncestors];
            if (filterMode === config.FILTER_WHITELIST && rulesFolders.includes(itemPath)) {
              if (!nextWhitelisted.includes(itemPath)) {
                nextWhitelisted.push(itemPath);
              }
            }

            let recurse = shouldProcess;
            if (!recurse && filterMode === config.FILTER_WHITELIST) {
              // Whitelist check to recurse folders
              let canContainWhitelisted = false;
              for (const rfPath of rulesFiles) {
                if (rfPath.startsWith(itemPath + path.sep)) {
                  canContainWhitelisted = true;
                  break;
                }
              }
              if (!canContainWhitelisted) {
                for (const rfoPath of rulesFolders) {
                  if (rfoPath === itemPath || rfoPath.startsWith(itemPath + path.sep)) {
                    canContainWhitelisted = true;
                    break;
                  }
                }
              }
              recurse = canContainWhitelisted;
            }

            if (recurse) {
              await walk(itemPath, nextWhitelisted);
            }
          }
        }
      } catch (err) {
        // Read errors ignored
      }
    }

    await walk(normalizedScanDir, currentWhitelisted);

    res.json({
      treeTokens,
      contentTokens,
      totalEstimatedTokens: treeTokens + contentTokens,
      totalFiles: fileCount,
      scannedFiles: fileCount - ignoredFileCount,
      ignoredFiles: ignoredFileCount
    });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Start server
app.listen(PORT, () => {
  console.log(`Codebase Scanner Web App listening at http://localhost:${PORT}`);
});
