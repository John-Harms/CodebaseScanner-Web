// Client-Side App Controller for Codebase Scanner Web App

// App State
let profiles = {};
let activeProfileName = '';
let activeTab = 'explorer';

// Ignore Rules State
let currentRules = { files: [], folders: [], treeBlacklist: [] };
let rulesDirty = false;

// Browser Modal State
let currentBrowserPath = '';
let selectedBrowserPath = '';
let browserMode = 'folder'; // 'folder', 'file', or 'save'
let browserCallback = null;

// --- Initialize App ---
document.addEventListener('DOMContentLoaded', () => {
  loadProfilesFromServer();
  
  // Set up event listeners for inputs to auto-track modifications
  const inputIds = ['scan-dir', 'save-file', 'rules-file', 'filter-mode', 'generate-tree'];
  inputIds.forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener('change', () => {
        updateActiveProfileStateFromUI();
      });
    }
  });

  // Setup Browser Up Button
  const upBtn = document.getElementById('browser-up-btn');
  if (upBtn) {
    upBtn.addEventListener('click', () => {
      const parent = upBtn.dataset.parentPath;
      if (parent && parent !== 'null') {
        loadBrowserDirectory(parent);
      }
    });
  }

  // Setup Browser Confirm Button
  const confirmBtn = document.getElementById('browser-confirm-btn');
  if (confirmBtn) {
    confirmBtn.addEventListener('click', () => {
      // In folder mode, confirm takes the current directory path if no sub-item is selected
      let finalPath = selectedBrowserPath || currentBrowserPath;
      if (browserMode === 'folder') {
        finalPath = currentBrowserPath;
      }
      if (browserCallback && finalPath) {
        browserCallback(finalPath);
        closeBrowserModal();
      } else {
        showToast('Please select a valid path.', 'danger');
      }
    });
  }
});

// --- Tab Navigation ---
function switchTab(tabId) {
  activeTab = tabId;
  
  // Update Tab Headers
  document.getElementById('tab-explorer').classList.toggle('workspace-layout__tab--active', tabId === 'explorer');
  document.getElementById('tab-rules').classList.toggle('workspace-layout__tab--active', tabId === 'rules');
  
  // Update Tab Panes
  document.getElementById('pane-explorer').classList.toggle('workspace-layout__pane--active', tabId === 'explorer');
  document.getElementById('pane-rules').classList.toggle('workspace-layout__pane--active', tabId === 'rules');

  if (tabId === 'rules') {
    // If ignore file path is set, load ignore rules
    const rulesFile = document.getElementById('rules-file').value.trim();
    if (rulesFile) {
      loadIgnoreRules(rulesFile);
    } else {
      renderIgnoreRulesEmpty('Please select an ignore rules file (.scanIgnore) to display rules.');
    }
  }
}

// --- Profiles Management ---

async function loadProfilesFromServer() {
  try {
    const res = await fetch('/api/profiles');
    const data = await res.json();
    profiles = data.profiles || {};
    activeProfileName = data.lastActive || '';
    
    renderProfilesList();
    if (activeProfileName && profiles[activeProfileName]) {
      loadProfileToUI(activeProfileName);
    } else {
      updateStatus('Select or create a profile to get started.');
    }
  } catch (err) {
    showToast('Failed to load profiles from server.', 'danger');
  }
}

function renderProfilesList() {
  const container = document.getElementById('profile-list');
  container.innerHTML = '';
  
  for (let name in profiles) {
    const li = document.createElement('li');
    li.className = `profile-list__item ${name === activeProfileName ? 'profile-list__item--active' : ''}`;
    li.dataset.profileName = name;
    li.onclick = () => selectProfile(name);
    
    const span = document.createElement('span');
    span.className = 'profile-list__name';
    span.textContent = name;
    
    const actions = document.createElement('div');
    actions.className = 'profile-list__actions';
    
    const delBtn = document.createElement('button');
    delBtn.className = 'btn btn--danger btn--sm btn--icon';
    delBtn.title = 'Delete Profile';
    delBtn.onclick = (e) => deleteProfile(e, name);
    delBtn.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" class="w-3.5 h-3.5">
        <path stroke-linecap="round" stroke-linejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.24 9m4.788 0L12 7.605M13.65 19.4a15.018 15.018 0 01-10.7 0m10.7 0a15.018 15.018 0 001.4-5.905m-11.4 0A15.018 15.018 0 004 13.5V7.605m6.25-3.605a1.25 1.25 0 011.25-1.25h1.5a1.25 1.25 0 011.25 1.25M6.25 4h11.5" />
      </svg>
    `;
    
    actions.appendChild(delBtn);
    li.appendChild(span);
    li.appendChild(actions);
    container.appendChild(li);
  }
}

function selectProfile(name) {
  if (activeProfileName === name) return;
  activeProfileName = name;
  
  // Update UI active class
  document.querySelectorAll('.profile-list__item').forEach(el => {
    el.classList.toggle('profile-list__item--active', el.dataset.profileName === name);
  });
  
  loadProfileToUI(name);
  saveActiveProfileNameOnServer();
}

function loadProfileToUI(name) {
  const profile = profiles[name];
  if (!profile) return;
  
  document.getElementById('scan-dir').value = profile.scan_directory || '';
  document.getElementById('save-file').value = profile.save_filepath || '';
  document.getElementById('rules-file').value = profile.rules_filepath || '';
  document.getElementById('filter-mode').value = profile.filter_mode || 'blacklist';
  document.getElementById('generate-tree').checked = profile.generate_directory_tree !== false;
  
  updateStatus(`Loaded profile: ${name}`);
  
  // Reload Tree & Metrics
  reloadTreeExplorer();
  if (activeTab === 'rules') {
    loadIgnoreRules(profile.rules_filepath);
  }
}

function updateActiveProfileStateFromUI() {
  if (!activeProfileName) return;
  
  const profile = profiles[activeProfileName];
  if (!profile) return;
  
  profile.scan_directory = document.getElementById('scan-dir').value.trim();
  profile.save_filepath = document.getElementById('save-file').value.trim();
  profile.rules_filepath = document.getElementById('rules-file').value.trim();
  profile.filter_mode = document.getElementById('filter-mode').value;
  profile.generate_directory_tree = document.getElementById('generate-tree').checked;
}

async function saveActiveProfile() {
  if (!activeProfileName) {
    showToast('Please select or create a profile first.', 'danger');
    return;
  }
  
  updateActiveProfileStateFromUI();
  
  try {
    const res = await fetch('/api/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profiles,
        lastActive: activeProfileName
      })
    });
    
    if (res.ok) {
      showToast('Profile configuration saved.', 'success');
      updateStatus(`Saved profile: ${activeProfileName}`);
      reloadTreeExplorer(true);
      if (activeTab === 'rules') {
        loadIgnoreRules(profiles[activeProfileName].rules_filepath);
      }
    } else {
      const err = await res.json();
      showToast('Error saving profile: ' + err.error, 'danger');
    }
  } catch (err) {
    showToast('Network error saving profile.', 'danger');
  }
}

// Save profile state without sending a success toast alert (for automated tree updates)
async function saveActiveProfileQuietly() {
  if (!activeProfileName) return;
  updateActiveProfileStateFromUI();
  try {
    await fetch('/api/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profiles, lastActive: activeProfileName })
    });
  } catch (err) {
    console.error('Failed to auto-save profile state:', err);
  }
}

async function saveActiveProfileNameOnServer() {
  try {
    await fetch('/api/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profiles,
        lastActive: activeProfileName
      })
    });
  } catch (err) {
    console.error('Error saving active profile name:', err);
  }
}

function promptCreateProfile() {
  const name = prompt('Enter name for the new profile:');
  if (!name) return;
  const cleanedName = name.trim();
  if (!cleanedName) return;
  
  if (profiles[cleanedName]) {
    showToast('A profile with that name already exists.', 'danger');
    return;
  }
  
  // Create profile structure
  profiles[cleanedName] = {
    scan_directory: '',
    save_filepath: '',
    rules_directory: '',
    rules_filepath: '',
    filter_mode: 'blacklist',
    directory_tree_blacklist: [],
    generate_directory_tree: true
  };
  
  activeProfileName = cleanedName;
  renderProfilesList();
  loadProfileToUI(cleanedName);
  saveActiveProfile();
}

async function deleteProfile(e, name) {
  e.stopPropagation(); // Avoid selecting the profile
  if (!confirm(`Are you sure you want to delete profile "${name}"?`)) return;
  
  delete profiles[name];
  
  if (activeProfileName === name) {
    const keys = Object.keys(profiles);
    activeProfileName = keys.length > 0 ? keys[0] : '';
  }
  
  renderProfilesList();
  if (activeProfileName) {
    loadProfileToUI(activeProfileName);
  } else {
    // Clear UI inputs
    document.getElementById('scan-dir').value = '';
    document.getElementById('save-file').value = '';
    document.getElementById('rules-file').value = '';
    document.getElementById('filter-mode').value = 'blacklist';
    document.getElementById('generate-tree').checked = true;
    document.getElementById('tree-root').innerHTML = '<li class="text-sm italic text-gray-500">Please select a valid Scan Directory to populate the tree view.</li>';
    clearFooterMetrics();
    updateStatus('Profiles cleared.');
  }
  
  // Persist change
  try {
    await fetch('/api/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profiles,
        lastActive: activeProfileName
      })
    });
    showToast('Profile deleted.', 'success');
  } catch (err) {
    showToast('Failed to save profile deletion.', 'danger');
  }
}

// --- Interactive Directory Tree Explorer ---

let expandedPaths = new Set();

async function reloadTreeExplorer(preserveState = false) {
  const scanDir = document.getElementById('scan-dir').value.trim();
  const rulesFile = document.getElementById('rules-file').value.trim();
  const filterMode = document.getElementById('filter-mode').value;
  const treeRoot = document.getElementById('tree-root');
  
  if (!scanDir) {
    treeRoot.innerHTML = '<li class="text-sm italic text-gray-500">Please select a valid Scan Directory to populate the tree view.</li>';
    clearFooterMetrics();
    return;
  }
  
  if (preserveState) {
    // Capture expanded paths
    expandedPaths.clear();
    document.querySelectorAll('.tree__toggle--expanded').forEach(toggle => {
      const header = toggle.closest('.tree__node-header');
      if (header && header.dataset.nodePath) {
        expandedPaths.add(header.dataset.nodePath);
      }
    });
  } else {
    expandedPaths.clear();
  }

  // Capture scroll positions of all possible scroll containers
  const explorerBody = document.querySelector('.explorer__body');
  const scrollTop = (preserveState && explorerBody) ? explorerBody.scrollTop : 0;
  const paneExplorer = document.getElementById('pane-explorer');
  const paneScrollTop = (preserveState && paneExplorer) ? paneExplorer.scrollTop : 0;
  const windowScrollTop = preserveState ? (window.scrollY || document.documentElement.scrollTop) : 0;
  
  // Keep existing DOM visible during reload to prevent container height collapse if preserving state
  const hasExistingTree = treeRoot.querySelector('.tree__node') !== null;
  if (!preserveState || !hasExistingTree) {
    treeRoot.innerHTML = '<li class="text-sm italic text-gray-400">Loading directory tree representation...</li>';
  }
  updateStatus('Analyzing directory structure...');
  
  const blacklist = activeProfileName && profiles[activeProfileName] ? profiles[activeProfileName].directory_tree_blacklist : [];
  
  try {
    const res = await fetch('/api/tree', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scanDir,
        rulesFile,
        filterMode,
        treeBlacklist: blacklist
      })
    });
    
    if (res.ok) {
      const treeData = await res.json();
      treeRoot.innerHTML = '';
      renderTreeNode(treeData, treeRoot, true);
      updateStatus('Directory tree loaded.');
      
      // Restore scroll positions in the same synchronous frame
      if (preserveState) {
        if (explorerBody) {
          explorerBody.scrollTop = scrollTop;
        }
        if (paneExplorer) {
          paneExplorer.scrollTop = paneScrollTop;
        }
        window.scrollTo(0, windowScrollTop);
      }
      
      // Calculate token estimation metrics
      estimateMetrics();
    } else {
      const err = await res.json();
      treeRoot.innerHTML = `<li class="text-sm text-red-400">Error reading directory tree: ${err.error}</li>`;
      updateStatus('Error loading tree.');
      clearFooterMetrics();
    }
  } catch (err) {
    treeRoot.innerHTML = '<li class="text-sm text-red-400">Network error loading directory structure.</li>';
    clearFooterMetrics();
  }
}

let showHiddenDirs = false;

function toggleShowHiddenDirs() {
  showHiddenDirs = !showHiddenDirs;
  const btn = document.getElementById('show-hidden-btn');
  if (btn) {
    btn.textContent = showHiddenDirs ? '👁 Hide Blacklisted' : '👁 Show Blacklisted';
    btn.classList.toggle('btn--primary', showHiddenDirs);
  }
  
  // Toggle visibility of blacklisted node elements
  document.querySelectorAll('.tree__node-header--blacklisted').forEach(header => {
    const li = header.closest('li.tree__node');
    if (li) {
      li.style.display = showHiddenDirs ? 'block' : 'none';
    }
  });
}

function renderTreeNode(node, container, isRoot = false) {
  const li = document.createElement('li');
  li.className = 'tree__node';
  if (node.isBlacklisted) {
    li.style.display = showHiddenDirs ? 'block' : 'none';
  }
  
  const header = document.createElement('div');
  header.className = 'tree__node-header';
  header.dataset.nodePath = node.path; // Store path for expansion tracking
  if (node.isBlacklisted) {
    header.classList.add('tree__node-header--blacklisted');
  }
  if (node.isRuleApplied) {
    header.classList.add('tree__node-header--ignored');
  }
  
  // Column 1: Name (Expander + Icon + Label)
  const nameCol = document.createElement('div');
  nameCol.className = 'tree__column tree__column--name';
  
  let toggleSpan = null;
  if (node.isDirectory && node.children && node.children.length > 0) {
    toggleSpan = document.createElement('span');
    toggleSpan.className = 'tree__toggle';
    toggleSpan.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
        <path stroke-linecap="round" stroke-linejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
      </svg>
    `;
    nameCol.appendChild(toggleSpan);
  } else {
    const spacer = document.createElement('span');
    spacer.style.width = '16px';
    nameCol.appendChild(spacer);
  }
  
  const iconSpan = document.createElement('span');
  iconSpan.className = `tree__icon ${node.isDirectory ? 'tree__icon--folder' : 'tree__icon--file'}`;
  if (node.isDirectory) {
    iconSpan.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" class="w-4 h-4">
        <path d="M2 4.75A.75.75 0 012.75 4h4.818a.75.75 0 01.53.22l1.22 1.22H17.25a.75.75 0 01.75.75v8.06a.75.75 0 01-.75.75H2.75a.75.75 0 01-.75-.75V4.75z" />
      </svg>
    `;
  } else {
    iconSpan.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" class="w-4 h-4">
        <path fill-rule="evenodd" d="M15.621 4.379a3 3 0 00-4.242 0l-7 7a3 3 0 004.242 4.242l7-7a3 3 0 000-4.242zM13.5 6.5l-7 7a1 1 0 01-1.414-1.414l7-7a1 1 0 011.414 1.414z" clip-rule="evenodd" />
      </svg>
    `;
  }
  nameCol.appendChild(iconSpan);
  
  const label = document.createElement('span');
  label.className = 'tree__label';
  label.textContent = node.name;
  if (node.error) {
    label.textContent += ` (Error: ${node.error})`;
    label.style.color = 'var(--color-danger)';
  }
  nameCol.appendChild(label);
  header.appendChild(nameCol);
  
  // Column 2: Scan Rule Checkbox
  const scanRuleCol = document.createElement('div');
  scanRuleCol.className = 'tree__column tree__column--scan-rule';
  if (isRoot) {
    scanRuleCol.textContent = '—';
    scanRuleCol.style.color = 'var(--color-text-dim)';
  } else {
    const scanRuleCheckbox = document.createElement('input');
    scanRuleCheckbox.type = 'checkbox';
    scanRuleCheckbox.className = 'tree__checkbox';
    scanRuleCheckbox.checked = node.isRuleApplied;
    scanRuleCheckbox.title = node.isRuleApplied ? 'Rule is active (click to remove)' : 'Apply rule to ignore/include';
    scanRuleCheckbox.onclick = (e) => e.stopPropagation();
    scanRuleCheckbox.onchange = async (e) => {
      e.stopPropagation();
      await toggleRuleOnServer('scan_rule', node.path, node.isDirectory, e.target.checked);
    };
    scanRuleCol.appendChild(scanRuleCheckbox);
  }
  header.appendChild(scanRuleCol);
  
  // Column 3: Tree Blacklist Checkbox
  const blacklistCol = document.createElement('div');
  blacklistCol.className = 'tree__column tree__column--tree-blacklist';
  if (isRoot) {
    blacklistCol.textContent = '—';
    blacklistCol.style.color = 'var(--color-text-dim)';
  } else if (node.isDirectory) {
    const blacklistCheckbox = document.createElement('input');
    blacklistCheckbox.type = 'checkbox';
    blacklistCheckbox.className = 'tree__checkbox';
    blacklistCheckbox.checked = node.isBlacklisted;
    blacklistCheckbox.title = node.isBlacklisted ? 'Blacklisted from tree (click to remove)' : 'Blacklist folder from output tree';
    blacklistCheckbox.onclick = (e) => e.stopPropagation();
    blacklistCheckbox.onchange = async (e) => {
      e.stopPropagation();
      await toggleRuleOnServer('tree_blacklist', node.path, node.isDirectory, e.target.checked);
    };
    blacklistCol.appendChild(blacklistCheckbox);
  } else {
    blacklistCol.textContent = '—';
    blacklistCol.style.color = 'var(--color-text-dim)';
  }
  header.appendChild(blacklistCol);
  
  // Column 4: Tokens
  const tokensCol = document.createElement('div');
  tokensCol.className = 'tree__column tree__column--tokens';
  if (isRoot) {
    tokensCol.textContent = '—';
    tokensCol.style.color = 'var(--color-text-dim)';
  } else if (node.isLarge) {
    tokensCol.innerHTML = '<span class="text-amber-400" title="Contains >500 items. Tokens calculation bypassed.">⚠ Large</span>';
  } else {
    tokensCol.textContent = node.tokens > 0 ? node.tokens.toLocaleString() : '—';
  }
  header.appendChild(tokensCol);
  
  li.appendChild(header);
  
  // Render children
  let contentContainer = null;
  if (node.isDirectory && node.children && node.children.length > 0) {
    contentContainer = document.createElement('ul');
    contentContainer.className = 'tree__node-content';
    
    // Automatically expand root or if it was previously expanded
    if (isRoot || expandedPaths.has(node.path)) {
      contentContainer.classList.add('tree__node-content--visible');
      if (toggleSpan) toggleSpan.classList.add('tree__toggle--expanded');
    }
    
    node.children.forEach(child => {
      renderTreeNode(child, contentContainer, false);
    });
    li.appendChild(contentContainer);
  }
  
  // Double-click expander action
  if (toggleSpan && contentContainer) {
    toggleSpan.onclick = (e) => {
      e.stopPropagation();
      const isVisible = contentContainer.classList.toggle('tree__node-content--visible');
      toggleSpan.classList.toggle('tree__toggle--expanded', isVisible);
    };
    
    header.ondblclick = (e) => {
      if (e.target.type === 'checkbox') return;
      e.stopPropagation();
      const isVisible = contentContainer.classList.toggle('tree__node-content--visible');
      toggleSpan.classList.toggle('tree__toggle--expanded', isVisible);
    };
  }
  
  container.appendChild(li);
}

async function toggleRuleOnServer(ruleType, itemPath, isDirectory, isChecked) {
  const filepath = document.getElementById('rules-file').value.trim();
  if (!filepath) {
    showToast('Please select or create an ignore rules file (.scanIgnore) first.', 'danger');
    return;
  }
  
  // Update in-memory lists
  if (ruleType === 'scan_rule') {
    if (isDirectory) {
      if (isChecked) {
        if (!currentRules.folders.includes(itemPath)) currentRules.folders.push(itemPath);
      } else {
        currentRules.folders = currentRules.folders.filter(p => p !== itemPath);
      }
    } else {
      if (isChecked) {
        if (!currentRules.files.includes(itemPath)) currentRules.files.push(itemPath);
      } else {
        currentRules.files = currentRules.files.filter(p => p !== itemPath);
      }
    }
  } else if (ruleType === 'tree_blacklist') {
    if (isChecked) {
      if (!currentRules.treeBlacklist.includes(itemPath)) currentRules.treeBlacklist.push(itemPath);
    } else {
      currentRules.treeBlacklist = currentRules.treeBlacklist.filter(p => p !== itemPath);
    }
    
    // Sync blacklist with profile
    if (activeProfileName && profiles[activeProfileName]) {
      profiles[activeProfileName].directory_tree_blacklist = currentRules.treeBlacklist;
      saveActiveProfileQuietly();
    }
  }
  
  try {
    const res = await fetch('/api/rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filepath,
        files: currentRules.files,
        folders: currentRules.folders,
        treeBlacklist: currentRules.treeBlacklist
      })
    });
    
    if (res.ok) {
      rulesDirty = false;
      showToast('Scan rules saved.', 'success');
      if (activeTab === 'rules') {
        renderRulesList();
      }
      reloadTreeExplorer(true);
    } else {
      const err = await res.json();
      showToast('Error saving rules: ' + err.error, 'danger');
    }
  } catch (err) {
    showToast('Network error saving ignore rules.', 'danger');
  }
}

// --- Token Estimation Metrics ---

async function estimateMetrics() {
  const scanDir = document.getElementById('scan-dir').value.trim();
  const rulesFile = document.getElementById('rules-file').value.trim();
  const filterMode = document.getElementById('filter-mode').value;
  const generateTree = document.getElementById('generate-tree').checked;
  const blacklist = activeProfileName && profiles[activeProfileName] ? profiles[activeProfileName].directory_tree_blacklist : [];
  
  if (!scanDir) return;
  
  document.getElementById('status-text').innerText = 'Estimating tokens...';
  
  try {
    const res = await fetch('/api/scan/estimate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scanDir,
        rulesFile,
        filterMode,
        treeBlacklist: blacklist,
        generateTree
      })
    });
    
    if (res.ok) {
      const metrics = await res.json();
      document.getElementById('metric-files').innerText = `Files: ${metrics.scannedFiles}/${metrics.totalFiles}`;
      document.getElementById('metric-tokens').innerText = `Tokens: ${metrics.totalEstimatedTokens.toLocaleString()}`;
      document.getElementById('status-text').innerText = 'Ready';
    }
  } catch (err) {
    console.error('Error fetching token estimation:', err);
    document.getElementById('status-text').innerText = 'Ready (estimation failed)';
  }
}

function clearFooterMetrics() {
  document.getElementById('metric-files').innerText = 'Files: 0/0';
  document.getElementById('metric-tokens').innerText = 'Tokens: 0';
}

// --- Ignore Rules file management ---

async function loadIgnoreRules(filepath) {
  if (!filepath) {
    renderIgnoreRulesEmpty('Please select an ignore rules file (.scanIgnore) to display rules.');
    return;
  }
  
  const list = document.getElementById('rules-list');
  list.innerHTML = '<li class="text-sm text-gray-400 italic p-3">Loading ignore rules...</li>';
  
  const statusContainer = document.getElementById('rules-file-status');
  
  try {
    const res = await fetch(`/api/rules?filepath=${encodeURIComponent(filepath)}`);
    if (res.ok) {
      currentRules = await res.json();
      rulesDirty = false;
      if (activeProfileName && profiles[activeProfileName]) {
        profiles[activeProfileName].directory_tree_blacklist = currentRules.treeBlacklist || [];
        saveActiveProfileQuietly();
      }
      
      // Update UI file exist status banner
      if (statusContainer) {
        if (currentRules.exists) {
          statusContainer.classList.add('hidden');
        } else {
          statusContainer.classList.remove('hidden');
        }
      }
      
      renderRulesList();
    } else {
      const err = await res.json();
      renderIgnoreRulesEmpty(`Error loading rules: ${err.error}`);
    }
  } catch (err) {
    renderIgnoreRulesEmpty('Network error loading ignore rules.');
  }
}

async function createRulesFileOnDisk() {
  const filepath = document.getElementById('rules-file').value.trim();
  if (!filepath) {
    showToast('Please select or specify a rules filepath first.', 'danger');
    return;
  }
  
  try {
    const res = await fetch('/api/rules/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filepath })
    });
    
    if (res.ok) {
      showToast('.scanIgnore file created successfully on disk!', 'success');
      loadIgnoreRules(filepath);
    } else {
      const err = await res.json();
      showToast('Error creating rules file: ' + err.error, 'danger');
    }
  } catch (err) {
    showToast('Network error creating rules file.', 'danger');
  }
}

function renderRulesList() {
  const container = document.getElementById('rules-list');
  container.innerHTML = '';
  
  const hasFiles = currentRules.files && currentRules.files.length > 0;
  const hasFolders = currentRules.folders && currentRules.folders.length > 0;
  const hasTree = currentRules.treeBlacklist && currentRules.treeBlacklist.length > 0;
  
  if (!hasFiles && !hasFolders && !hasTree) {
    container.innerHTML = '<div class="rules-panel__empty">Ignore file is empty. Click "+ Ignore File" or "+ Ignore Folder" to add rules.</div>';
    return;
  }
  
  // Render Files Section
  if (hasFiles) {
    currentRules.files.forEach(filepath => {
      createRuleRow(container, 'file', filepath);
    });
  }
  
  // Render Folders Section
  if (hasFolders) {
    currentRules.folders.forEach(filepath => {
      createRuleRow(container, 'folder', filepath);
    });
  }
  
  // Render TreeBlacklist Section
  if (hasTree) {
    currentRules.treeBlacklist.forEach(filepath => {
      createRuleRow(container, 'tree', filepath);
    });
  }
}

function createRuleRow(container, type, pathValue) {
  const li = document.createElement('li');
  li.className = 'rules-panel__item';
  
  const typeSpan = document.createElement('span');
  typeSpan.className = `rules-panel__item-type rules-panel__item-type--${type}`;
  typeSpan.textContent = type;
  
  const pathSpan = document.createElement('span');
  pathSpan.className = 'rules-panel__item-path';
  pathSpan.textContent = pathValue;
  pathSpan.title = pathValue;
  
  const delBtn = document.createElement('button');
  delBtn.className = 'btn btn--danger btn--sm btn--icon';
  delBtn.title = 'Remove Rule';
  delBtn.onclick = () => removeIgnoreRule(type, pathValue);
  delBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-3.5 h-3.5">
      <path stroke-linecap="round" stroke-linejoin="round" d="M19.5 12h-15" />
    </svg>
  `;
  
  li.appendChild(typeSpan);
  li.appendChild(pathSpan);
  li.appendChild(delBtn);
  container.appendChild(li);
}

function renderIgnoreRulesEmpty(message) {
  document.getElementById('rules-list').innerHTML = `
    <div class="rules-panel__empty">${message}</div>
  `;
}

function addIgnoreRule(type, filepath) {
  if (type === 'file') {
    if (!currentRules.files.includes(filepath)) {
      currentRules.files.push(filepath);
      rulesDirty = true;
    }
  } else if (type === 'folder') {
    if (!currentRules.folders.includes(filepath)) {
      currentRules.folders.push(filepath);
      rulesDirty = true;
    }
  } else if (type === 'tree') {
    if (!currentRules.treeBlacklist.includes(filepath)) {
      currentRules.treeBlacklist.push(filepath);
      rulesDirty = true;
    }
  }
  
  renderRulesList();
  showToast(`Added ${type} ignore pattern. Remember to save changes!`, 'success');
}

function removeIgnoreRule(type, filepath) {
  if (type === 'file') {
    currentRules.files = currentRules.files.filter(p => p !== filepath);
  } else if (type === 'folder') {
    currentRules.folders = currentRules.folders.filter(p => p !== filepath);
  } else if (type === 'tree') {
    currentRules.treeBlacklist = currentRules.treeBlacklist.filter(p => p !== filepath);
  }
  
  rulesDirty = true;
  renderRulesList();
  showToast(`Removed rule. Remember to save changes!`, 'warning');
}

async function saveRulesFile() {
  const filepath = document.getElementById('rules-file').value.trim();
  if (!filepath) {
    showToast('Please specify an ignore rules file path.', 'danger');
    return;
  }
  
  try {
    const res = await fetch('/api/rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filepath,
        files: currentRules.files,
        folders: currentRules.folders,
        treeBlacklist: currentRules.treeBlacklist
      })
    });
    
    if (res.ok) {
      rulesDirty = false;
      showToast('Ignore rules file saved successfully!', 'success');
      reloadTreeExplorer(true); // Refresh tree view to display changes
    } else {
      const err = await res.json();
      showToast('Error saving ignore file: ' + err.error, 'danger');
    }
  } catch (err) {
    showToast('Network error saving ignore file.', 'danger');
  }
}

async function loadDefaultRules() {
  const filepath = document.getElementById('rules-file').value.trim();
  if (!filepath) {
    showToast('Specify an ignore file path first.', 'danger');
    return;
  }
  
  try {
    const res = await fetch('/api/rules/defaults');
    if (res.ok) {
      const defaults = await res.json();
      
      let added = 0;
      defaults.file.forEach(pattern => {
        if (!currentRules.files.includes(pattern)) {
          currentRules.files.push(pattern);
          added++;
        }
      });
      defaults.folder.forEach(pattern => {
        if (!currentRules.folders.includes(pattern)) {
          currentRules.folders.push(pattern);
          added++;
        }
      });
      
      if (added > 0) {
        rulesDirty = true;
        renderRulesList();
        showToast(`Loaded ${added} default ignore rules. Click Save to persist.`, 'success');
      } else {
        showToast('Default ignore rules are already loaded.', 'warning');
      }
    }
  } catch (err) {
    showToast('Failed to load default ignore rules.', 'danger');
  }
}

function addRulePrompt(type) {
  const filepath = document.getElementById('rules-file').value.trim();
  if (!filepath) {
    showToast('Select an ignore rules file first.', 'danger');
    return;
  }
  
  const currentDir = filepath.substring(0, filepath.lastIndexOf('/')) || '.';
  
  if (type === 'file') {
    browseFileGeneric('Select File to Ignore', currentDir, (pathSelected) => {
      addIgnoreRule('file', pathSelected);
    });
  } else {
    browseFolderGeneric('Select Folder to Ignore', currentDir, (pathSelected) => {
      addIgnoreRule('folder', pathSelected);
    });
  }
}

// --- Directory Browser Modal Controller ---

function browseFolder(inputId) {
  const currentVal = document.getElementById(inputId).value.trim();
  browseFolderGeneric('Select Scan Directory', currentVal, (pathSelected) => {
    document.getElementById(inputId).value = pathSelected;
    
    // Auto-detect and set ignore rules path to [selectedFolder]/.scanIgnore
    const rulesInput = document.getElementById('rules-file');
    if (rulesInput && inputId === 'scan-dir') {
      const autoIgnorePath = pathSelected.endsWith('/') ? pathSelected + '.scanIgnore' : pathSelected + '/.scanIgnore';
      rulesInput.value = autoIgnorePath;
    }
    
    updateActiveProfileStateFromUI();
    reloadTreeExplorer();
    
    // Load ignore rules automatically for the newly set path
    if (rulesInput && inputId === 'scan-dir') {
      loadIgnoreRules(rulesInput.value);
    }
  });
}

function browseFile(inputId) {
  const currentVal = document.getElementById(inputId).value.trim();
  browseFileGeneric('Select Ignore Rules File (.scanIgnore)', currentVal, (pathSelected) => {
    document.getElementById(inputId).value = pathSelected;
    updateActiveProfileStateFromUI();
    loadIgnoreRules(pathSelected);
  });
}

function browseSaveFile(inputId) {
  const currentVal = document.getElementById(inputId).value.trim();
  const initialPath = currentVal.substring(0, currentVal.lastIndexOf('/')) || '';
  
  browseFolderGeneric('Select Output File Location', initialPath, (pathSelected) => {
    // Append standard filename to path
    const fileSeparator = pathSelected.endsWith('/') ? '' : '/';
    document.getElementById(inputId).value = pathSelected + fileSeparator + 'ProgramCodebaseContext.txt';
    updateActiveProfileStateFromUI();
  });
}

function browseFolderGeneric(title, initialPath, callback) {
  browserMode = 'folder';
  browserCallback = callback;
  openBrowserModal(title, initialPath);
}

function browseFileGeneric(title, initialPath, callback) {
  browserMode = 'file';
  browserCallback = callback;
  openBrowserModal(title, initialPath);
}

function openBrowserModal(title, initialPath) {
  document.getElementById('browser-modal-title').textContent = title;
  
  // Hide confirm select folder button if selecting a file
  const confirmBtn = document.getElementById('browser-confirm-btn');
  confirmBtn.textContent = browserMode === 'folder' ? 'Select Current Folder' : 'Select Item';
  
  document.getElementById('browser-modal').classList.add('dialog--visible');
  loadBrowserDirectory(initialPath || '');
}

function closeBrowserModal() {
  document.getElementById('browser-modal').classList.remove('dialog--visible');
  browserCallback = null;
  selectedBrowserPath = '';
}

async function loadBrowserDirectory(dirPath) {
  const listEl = document.getElementById('browser-list');
  const pathEl = document.getElementById('browser-path');
  const upBtn = document.getElementById('browser-up-btn');
  
  // Save old path for error rollback
  const oldPath = currentBrowserPath;
  listEl.innerHTML = '<li class="text-sm text-gray-400 italic p-3">Reading directory...</li>';
  selectedBrowserPath = '';
  
  try {
    const res = await fetch(`/api/browse?path=${encodeURIComponent(dirPath)}`);
    if (res.ok) {
      const data = await res.json();
      currentBrowserPath = data.currentPath;
      pathEl.textContent = data.currentPath;
      
      // Update UP Button data link
      upBtn.dataset.parentPath = data.parentPath;
      upBtn.disabled = !data.parentPath;
      
      listEl.innerHTML = '';
      
      if (data.entries.length === 0) {
        listEl.innerHTML = '<li class="text-sm text-gray-500 italic p-3">This folder is empty</li>';
        return;
      }
      
      data.entries.forEach(entry => {
        // In folder mode, hide files to avoid clutter
        if (browserMode === 'folder' && !entry.isDirectory) {
          return;
        }
        
        const li = document.createElement('li');
        li.className = 'file-browser__item';
        li.onclick = (e) => selectBrowserItem(e, li, entry.path);
        
        if (entry.isDirectory) {
          li.ondblclick = () => loadBrowserDirectory(entry.path);
        }
        
        const icon = document.createElement('span');
        icon.className = `file-browser__item-icon ${entry.isDirectory ? 'file-browser__item-icon--folder' : 'file-browser__item-icon--file'}`;
        if (entry.isDirectory) {
          icon.innerHTML = `
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" class="w-4 h-4">
              <path d="M2 4.75A.75.75 0 012.75 4h4.818a.75.75 0 01.53.22l1.22 1.22H17.25a.75.75 0 01.75.75v8.06a.75.75 0 01-.75.75H2.75a.75.75 0 01-.75-.75V4.75z" />
            </svg>
          `;
        } else {
          icon.innerHTML = `
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" class="w-4 h-4">
              <path fill-rule="evenodd" d="M4.25 2A2.25 2.25 0 002 4.25v11.5A2.25 2.25 0 004.25 18h11.5A2.25 2.25 0 0018 15.75V7.061c0-.597-.237-1.17-.659-1.591l-3.32-3.32A2.25 2.25 0 0012.439 1.5H4.25zM12 2.25V5a1.5 1.5 0 001.5 1.5h2.75L12 2.25z" clip-rule="evenodd" />
            </svg>
          `;
        }
        
        const name = document.createElement('span');
        name.className = 'file-browser__item-name';
        name.textContent = entry.name;
        
        li.appendChild(icon);
        li.appendChild(name);
        listEl.appendChild(li);
      });
      
    } else {
      const err = await res.json();
      showToast(`Access Denied: ${err.error}`, 'danger');
      if (oldPath && oldPath !== dirPath) {
        loadBrowserDirectory(oldPath);
      } else {
        loadBrowserDirectory('');
      }
    }
  } catch (err) {
    showToast('Failed to load directory.', 'danger');
    if (oldPath && oldPath !== dirPath) {
      loadBrowserDirectory(oldPath);
    }
  }
}

function selectBrowserItem(e, el, itemPath) {
  e.stopPropagation();
  
  document.querySelectorAll('.file-browser__item').forEach(item => {
    item.classList.remove('file-browser__item--selected');
  });
  
  el.classList.add('file-browser__item--selected');
  selectedBrowserPath = itemPath;
}

// --- Trigger Scan Process ---

let activeEventSource = null;

function triggerScan() {
  const scanDir = document.getElementById('scan-dir').value.trim();
  const rulesFile = document.getElementById('rules-file').value.trim();
  const filterMode = document.getElementById('filter-mode').value;
  const generateTree = document.getElementById('generate-tree').checked;
  const blacklist = activeProfileName && profiles[activeProfileName] ? profiles[activeProfileName].directory_tree_blacklist : [];
  
  if (!scanDir) {
    showToast('Please specify a scan directory.', 'danger');
    return;
  }
  
  // Toggle scanning states in UI
  const runBtn = document.getElementById('run-scan-btn');
  runBtn.disabled = true;
  runBtn.innerHTML = `
    <svg class="animate-spin -ml-1 mr-2 h-4 w-4 text-white inline" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
      <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
      <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
    </svg>
    Scanning...
  `;
  
  document.getElementById('progress-container').classList.add('status-bar__progress-container--visible');
  const progressBar = document.getElementById('progress-bar');
  progressBar.style.width = '15%'; // Initial loading state indicators
  
  const params = new URLSearchParams({
    scanDir,
    rulesFile,
    filterMode,
    treeBlacklist: JSON.stringify(blacklist),
    generateTree
  });
  
  // Set up Server Sent Events
  activeEventSource = new EventSource(`/api/scan?${params.toString()}`);
  
  activeEventSource.onmessage = (event) => {
    const data = JSON.parse(event.data);
    
    if (data.type === 'progress') {
      updateStatus(data.message);
      // Incrementally advance progress indicators
      let currentWidth = parseFloat(progressBar.style.width) || 0;
      if (currentWidth < 90) {
        progressBar.style.width = (currentWidth + 5) + '%';
      }
    } else if (data.type === 'error') {
      showToast('Scan Error: ' + data.message, 'danger');
      updateStatus('Scan failed: ' + data.message);
      cleanupScanExecution();
    } else if (data.type === 'complete') {
      // FIX: Close EventSource IMMEDIATELY before server closes stream to prevent trigger of onerror handler
      if (activeEventSource) {
        activeEventSource.close();
        activeEventSource = null;
      }

      progressBar.style.width = '100%';
      showToast('Codebase Scan Completed Successfully!', 'success');
      updateStatus('Complete! Snapshot context generated.');
      document.getElementById('metric-tokens').innerText = `Tokens: ${data.summary.tokens.toLocaleString()}`;
      
      // Update result modal values and open it
      document.getElementById('result-tokens').innerText = data.summary.tokens.toLocaleString();
      document.getElementById('result-files').innerText = data.summary.scannedFiles || 'N/A';
      openResultModal();
      
      cleanupScanExecution();
    }
  };
  
  activeEventSource.onerror = (err) => {
    // Only throw connection lost toast if we didn't explicitly close the EventSource
    if (activeEventSource) {
      showToast('Scan stopped due to connection interrupt.', 'danger');
      updateStatus('Error: Connection to scan process lost.');
      cleanupScanExecution();
    }
  };
}

function cleanupScanExecution() {
  if (activeEventSource) {
    activeEventSource.close();
    activeEventSource = null;
  }
  
  const runBtn = document.getElementById('run-scan-btn');
  runBtn.disabled = false;
  runBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-4 h-4 mr-1">
      <path stroke-linecap="round" stroke-linejoin="round" d="M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.348a1.125 1.125 0 010 1.971l-11.54 6.347a1.125 1.125 0 01-1.667-.985V5.653z" />
    </svg>
    Run Scan
  `;
  
  document.getElementById('progress-container').classList.remove('status-bar__progress-container--visible');
  document.getElementById('progress-bar').style.width = '0%';
}

// --- App Notifications UI (Toasts) ---

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  
  const textSpan = document.createElement('span');
  textSpan.textContent = message;
  toast.appendChild(textSpan);
  
  container.appendChild(toast);
  
  // Animate Entrance
  setTimeout(() => {
    toast.classList.add('toast--visible');
  }, 10);
  
  // Automatically Dismiss
  setTimeout(() => {
    toast.classList.remove('toast--visible');
    setTimeout(() => {
      toast.remove();
    }, 300);
  }, 4000);
}

function updateStatus(text) {
  document.getElementById('status-text').textContent = text;
}

// --- Result Modal Actions ---

function openResultModal() {
  document.getElementById('result-modal').classList.add('dialog--visible');
  loadResultPreview();
}

function closeResultModal() {
  document.getElementById('result-modal').classList.remove('dialog--visible');
}

async function loadResultPreview() {
  const previewTextarea = document.getElementById('result-preview');
  if (previewTextarea) {
    previewTextarea.value = 'Loading preview...';
    try {
      const res = await fetch('/api/scan/raw');
      if (res.ok) {
        previewTextarea.value = await res.text();
      } else {
        previewTextarea.value = 'Failed to load preview context.';
      }
    } catch (err) {
      previewTextarea.value = 'Error fetching raw scan content: ' + err.message;
    }
  }
}

async function copyScanToClipboard() {
  const preview = document.getElementById('result-preview');
  if (!preview) {
    showToast('Failed to find result preview element.', 'danger');
    return;
  }
  
  const text = preview.value;
  try {
    await navigator.clipboard.writeText(text);
    showToast('Codebase context copied to clipboard!', 'success');
    updateStatus('Context copied to clipboard.');
    closeResultModal();
  } catch (err) {
    showToast('Clipboard copy failed: ' + err.message, 'danger');
    updateStatus('Clipboard copy failed.');
  }
}

function downloadScanResult() {
  const preview = document.getElementById('result-preview');
  if (!preview) {
    showToast('Failed to find result preview element.', 'danger');
    return;
  }
  
  const text = preview.value;
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  
  const a = document.createElement('a');
  a.href = url;
  a.download = 'CodebaseContext.md';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  
  showToast('Codebase context file download started.', 'success');
  closeResultModal();
}
