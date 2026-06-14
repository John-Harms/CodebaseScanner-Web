const os = require('os');
const path = require('path');
const fs = require('fs');

const APP_NAME = 'CodebaseScanner';

function getAppdataDir() {
  let base;
  if (process.platform === 'win32') {
    base = process.env.APPDATA || os.homedir();
  } else {
    // macOS / Linux
    base = path.join(os.homedir(), '.config');
  }
  const appdataDir = path.join(base, APP_NAME);
  if (!fs.existsSync(appdataDir)) {
    fs.mkdirSync(appdataDir, { recursive: true });
  }
  return appdataDir;
}

const APPDATA_DIR = getAppdataDir();
const LEGACY_PROFILES_PATH = path.join(APPDATA_DIR, 'profiles.json');
const PROFILES_PATH = path.join(__dirname, 'profiles.json');

// Migrate legacy profiles to local folder if it exists but local doesn't
if (fs.existsSync(LEGACY_PROFILES_PATH) && !fs.existsSync(PROFILES_PATH)) {
  try {
    fs.copyFileSync(LEGACY_PROFILES_PATH, PROFILES_PATH);
    console.log(`[Config] Migrated existing profiles.json from legacy path: ${LEGACY_PROFILES_PATH} -> ${PROFILES_PATH}`);
  } catch (err) {
    console.error('[Config] Failed to migrate legacy profiles.json:', err);
  }
}

// Get the user's Downloads folder
function getDownloadsFolder() {
  const downloads = path.join(os.homedir(), 'Downloads');
  if (fs.existsSync(downloads) && fs.statSync(downloads).isDirectory()) {
    return downloads;
  }
  return os.homedir();
}

module.exports = {
  APP_NAME,
  APPDATA_DIR,
  PROFILES_PATH,
  DEFAULT_OUTPUT_FILENAME: 'ProgramCodebaseContext.txt',
  FILTER_BLACKLIST: 'blacklist',
  FILTER_WHITELIST: 'whitelist',
  getDownloadsFolder,
  
  // Maps file extensions to Markdown code block tags
  LANG_MAP: {
    '.py': 'python',
    '.js': 'javascript',
    '.jsx': 'javascript',
    '.ts': 'typescript',
    '.tsx': 'typescript',
    '.html': 'html',
    '.css': 'css',
    '.scss': 'scss',
    '.json': 'json',
    '.yaml': 'yaml',
    '.yml': 'yaml',
    '.md': 'markdown',
    '.sh': 'bash',
    '.java': 'java',
    '.cs': 'csharp',
    '.cpp': 'cpp',
    '.c': 'c',
    '.h': 'c',
    '.hpp': 'cpp',
    '.go': 'go',
    '.php': 'php',
    '.rb': 'ruby',
    '.rs': 'rust',
    '.swift': 'swift',
    '.kt': 'kotlin',
    '.kts': 'kotlin',
    '.sql': 'sql',
    '.xml': 'xml',
    '.dockerfile': 'dockerfile',
    '.txt': 'text',
    '.ejs': 'html',
    '.vue': 'html',
    '.svelte': 'html',
    '.mjs': 'javascript',
    '.cjs': 'javascript',
  }
};
