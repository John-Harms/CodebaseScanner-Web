// Codebase Scanner Local Web App Test Suite
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const ruleManager = require('./rule-manager');
const scanEngine = require('./scan-engine');

console.log('==============================================');
console.log('    Running Codebase Scanner Test Suite       ');
console.log('==============================================\n');

// 1. Test config
try {
  console.log('[Test] Verifying configurations...');
  assert.ok(config.APP_NAME === 'CodebaseScanner');
  assert.ok(typeof config.PROFILES_PATH === 'string');
  assert.ok(typeof config.LANG_MAP['.js'] === 'string');
  console.log('✓ Config definitions OK');
} catch (err) {
  console.error('✗ Config definitions failed:', err.message);
  process.exit(1);
}

// 2. Test INI Rule parser
const testIgnoreFile = path.join(__dirname, 'test_ignore.defaults');
try {
  console.log('[Test] Verifying Ignore Rules parser...');
  const mockContent = `
[Files]
test_file.js =

[Folders]
test_folder =

[TreeBlacklist]
ignored_node =
`;
  fs.writeFileSync(testIgnoreFile, mockContent, 'utf-8');

  const rules = ruleManager.loadIgnoreRules(testIgnoreFile);
  
  assert.ok(rules.files.some(f => f.endsWith('test_file.js')));
  assert.ok(rules.folders.some(f => f.endsWith('test_folder')));
  assert.ok(rules.treeBlacklist.some(f => f.endsWith('ignored_node')));
  console.log('✓ Ignore rules loaded and parsed successfully');

  // Test save
  const testIgnoreSaveFile = path.join(__dirname, 'test_ignore_saved.defaults');
  ruleManager.saveIgnoreRules(testIgnoreSaveFile, rules.files, rules.folders, rules.treeBlacklist);
  
  const savedRules = ruleManager.loadIgnoreRules(testIgnoreSaveFile);
  assert.deepStrictEqual(savedRules, rules);
  console.log('✓ Ignore rules serialization and saving OK');

  // Clean up
  fs.unlinkSync(testIgnoreFile);
  fs.unlinkSync(testIgnoreSaveFile);
} catch (err) {
  console.error('✗ Ignore Rules parsing failed:', err.message);
  if (fs.existsSync(testIgnoreFile)) fs.unlinkSync(testIgnoreFile);
  process.exit(1);
}

// 3. Test Scan Engine Logic
try {
  console.log('[Test] Verifying Scan Engine mappings...');
  assert.strictEqual(scanEngine.getLanguageHint('app.js'), 'javascript');
  assert.strictEqual(scanEngine.getLanguageHint('test.py'), 'python');
  assert.strictEqual(scanEngine.getLanguageHint('document.txt'), 'text');
  
  assert.ok(scanEngine.isTextFile('main.cpp'));
  assert.ok(scanEngine.isTextFile('package.json'));
  assert.ok(scanEngine.isTextFile('Makefile'));
  assert.ok(!scanEngine.isTextFile('image.png'));
  assert.ok(!scanEngine.isTextFile('archive.zip'));
  console.log('✓ Text-file mappings OK');
} catch (err) {
  console.error('✗ Scan Engine mappings failed:', err.message);
  process.exit(1);
}

// 4. Test Scan Engine Traversal
const mockDir = path.join(__dirname, 'mock_scan_dir');
try {
  console.log('[Test] Verifying scanning and filtering engine...');
  
  // Setup mock folder structure
  fs.mkdirSync(mockDir, { recursive: true });
  fs.mkdirSync(path.join(mockDir, 'ignored_folder'), { recursive: true });
  fs.mkdirSync(path.join(mockDir, 'scanned_folder'), { recursive: true });
  
  fs.writeFileSync(path.join(mockDir, 'test1.js'), 'const a = 1;', 'utf-8');
  fs.writeFileSync(path.join(mockDir, 'ignored_folder', 'secret.txt'), 'secret', 'utf-8');
  fs.writeFileSync(path.join(mockDir, 'scanned_folder', 'test2.py'), 'print("test")', 'utf-8');

  // Define rules
  const rulesFiles = [path.join(mockDir, 'test1.js')].map(p => path.normalize(p)); // blacklist file
  const rulesFolders = [path.join(mockDir, 'ignored_folder')].map(p => path.normalize(p)); // blacklist folder
  const filterMode = 'blacklist';
  const treeBlacklist = [];
  const defaultIgnorePatterns = { file: [], folder: [] };

  // Check shouldProcessItem
  const processTest1 = scanEngine.shouldProcessItem(
    path.join(mockDir, 'test1.js'), true, rulesFiles, rulesFolders, filterMode, [], treeBlacklist, defaultIgnorePatterns
  );
  assert.strictEqual(processTest1, false, 'Blacklisted file should not be processed');

  const processTest2 = scanEngine.shouldProcessItem(
    path.join(mockDir, 'scanned_folder', 'test2.py'), true, rulesFiles, rulesFolders, filterMode, [], treeBlacklist, defaultIgnorePatterns
  );
  assert.strictEqual(processTest2, true, 'Standard file should be processed');

  const processIgnoredFolder = scanEngine.shouldProcessItem(
    path.join(mockDir, 'ignored_folder'), false, rulesFiles, rulesFolders, filterMode, [], treeBlacklist, defaultIgnorePatterns
  );
  assert.strictEqual(processIgnoredFolder, false, 'Blacklisted folder should not be processed');

  console.log('✓ Traversal rule filtering OK');

  // Clean up mock directory
  fs.rmSync(mockDir, { recursive: true, force: true });
} catch (err) {
  console.error('✗ Scan Engine traversal failed:', err.message);
  if (fs.existsSync(mockDir)) fs.rmSync(mockDir, { recursive: true, force: true });
  process.exit(1);
}

console.log('\n==============================================');
console.log('          All Tests Passed Successfully!      ');
console.log('==============================================\n');
