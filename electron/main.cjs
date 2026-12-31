const { app, BrowserWindow, ipcMain, safeStorage, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const http = require('node:http');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');

let serverProcess = null;
let apiBaseUrl = '';
let mainWindow = null;
const singleInstanceLock = app.requestSingleInstanceLock();
if (!singleInstanceLock) app.quit();
else app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});

function loadOrCreateDatabaseKey(userData) {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Windows secure key storage is unavailable. RICHEST will not open local CBT records without encryption.');
  }
  const keyFile = path.join(userData, 'database-key.dpapi');
  if (fs.existsSync(keyFile)) {
    let key;
    try { key = Buffer.from(safeStorage.decryptString(fs.readFileSync(keyFile)), 'base64'); }
    catch { throw new Error('The protected local database key could not be opened. Existing CBT data has not been changed.'); }
    if (key.length !== 32) throw new Error('The protected local database key is invalid. Existing CBT data has not been changed.');
    return key.toString('base64');
  }
  const key = crypto.randomBytes(32);
  const encrypted = safeStorage.encryptString(key.toString('base64'));
  fs.writeFileSync(keyFile, encrypted, { mode: 0o600, flag: 'wx' });
  return key.toString('base64');
}

function findAvailablePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = address && typeof address === 'object' ? address.port : 0;
      probe.close(error => error ? reject(error) : resolve(port));
    });
  });
}

function probeLocalService(baseUrl) {
  return new Promise(resolve => {
    const request = http.get(baseUrl + '/api/health', response => {
      response.resume();
      resolve(response.statusCode === 200);
    });
    request.setTimeout(1200, () => { request.destroy(); resolve(false); });
    request.on('error', () => resolve(false));
  });
}

async function waitForLocalService(baseUrl, child) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('The built-in CBT service stopped unexpectedly.');
    if (await probeLocalService(baseUrl)) return;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error('The built-in CBT service did not start within 15 seconds.');
}

async function startLocalService() {
  const port = await findAvailablePort();
  const userData = app.getPath('userData');
  const dataDir = path.join(userData, 'data');
  const configFile = path.join(userData, 'admin-config.json');
  const databaseEncryptionKey = loadOrCreateDatabaseKey(userData);
  let config = {};
  try { config = JSON.parse(fs.readFileSync(configFile, 'utf8')); } catch {}
  const serverFile = app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar.unpacked', 'server', 'index.cjs')
    : path.join(__dirname, '../server/index.cjs');
  if (!fs.existsSync(serverFile)) throw new Error('The built-in CBT service files are missing from this installation.');
  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    RICHEST_HOST: '127.0.0.1',
    RICHEST_PORT: String(port),
    RICHEST_DATA_DIR: dataDir,
    RICHEST_ADMIN_CONFIG_FILE: configFile,
    RICHEST_ADMIN_EMAIL: config.adminEmail || 'wizardmaster979@gmail.com',
    RICHEST_ADMIN_PASSWORD_HASH: config.passwordHash || '',
    RICHEST_MODE: BUILD_MODE,
    RICHEST_ALLOW_FILE_ORIGIN: '1',
    RICHEST_DB_ENCRYPTION_KEY: databaseEncryptionKey,
    RICHEST_REQUIRE_ENCRYPTION: '1'
  };
  serverProcess = spawn(process.execPath, [serverFile], { env, stdio: 'ignore', windowsHide: true });
  serverProcess.once('exit', () => { serverProcess = null; });
  apiBaseUrl = 'http://127.0.0.1:' + port;
  await waitForLocalService(apiBaseUrl, serverProcess);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 900, minHeight: 620,
    title: 'RICHEST CBT Examination Client',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  mainWindow = win;
  win.on('closed', () => { if (mainWindow === win) mainWindow = null; });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://github.com/Kasuwarkanawa/RICHEST-CBT-EXAM-SYSTEM')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });
  win.loadFile(path.join(__dirname, '../dist/index.html'));
}

ipcMain.handle('richest:get-api-url', () => apiBaseUrl);

let BUILD_MODE = process.env.RICHEST_MODE || 'both';
try {
  const packagedMode = JSON.parse(fs.readFileSync(path.join(__dirname, 'build-mode.json'), 'utf8')).mode;
  if (['offline', 'online', 'both'].includes(packagedMode)) BUILD_MODE = packagedMode;
} catch {}

if (singleInstanceLock) app.whenReady().then(async () => {
  try {
    if (BUILD_MODE !== 'online') await startLocalService();
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  } catch (error) {
    const { dialog } = require('electron');
    dialog.showErrorBox('RICHEST CBT could not start', error.message || String(error));
    app.quit();
  }
});
app.on('before-quit', () => {
  if (serverProcess && !serverProcess.killed) serverProcess.kill();
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
