const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const { spawn } = require('node:child_process');

let serverProcess = null;
let apiBaseUrl = '';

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

async function waitForLocalService(baseUrl, child) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('The built-in CBT service stopped unexpectedly.');
    try {
      const response = await fetch(baseUrl + '/api/health');
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error('The built-in CBT service did not start within 15 seconds.');
}

async function startLocalService() {
  const port = await findAvailablePort();
  const userData = app.getPath('userData');
  const dataDir = path.join(userData, 'data');
  const configFile = path.join(userData, 'admin-config.json');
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
    RICHEST_ALLOW_FILE_ORIGIN: '1'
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
  win.loadFile(path.join(__dirname, '../dist/index.html'));
}

ipcMain.handle('richest:get-api-url', () => apiBaseUrl);

let BUILD_MODE = process.env.RICHEST_MODE || 'both';
try {
  const packagedMode = JSON.parse(fs.readFileSync(path.join(__dirname, 'build-mode.json'), 'utf8')).mode;
  if (['offline', 'online', 'both'].includes(packagedMode)) BUILD_MODE = packagedMode;
} catch {}

app.whenReady().then(async () => {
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
