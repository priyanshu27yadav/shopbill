const { app, BrowserWindow, Menu, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const net = require('net');
const { spawn, execSync } = require('child_process');

const PREFERRED_PORT = 18420;
let mainWindow = null;
let phpProcess = null;
let activePort = PREFERRED_PORT;
let isQuitting = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function getRuntimePaths() {
  const isPackaged = app.isPackaged;
  const backendDir = isPackaged
    ? path.join(process.resourcesPath, 'backend')
    : path.resolve(__dirname, '..', 'backend');

  const stagedPhpExe = isPackaged
    ? path.join(process.resourcesPath, 'php', 'php.exe')
    : path.join(__dirname, 'staged', 'php', 'php.exe');

  const phpExe = fs.existsSync(stagedPhpExe) ? stagedPhpExe : 'C:\\xampp\\php\\php.exe';
  const phpDir = path.dirname(phpExe);
  const phpIni = path.join(phpDir, 'php.ini');
  const storageDir = path.join(app.getPath('userData'), 'storage');
  const pidFile = path.join(app.getPath('userData'), 'php.pid');

  return { isPackaged, backendDir, phpExe, phpDir, phpIni, storageDir, pidFile };
}

function ensureStorageDirectories(storageDir) {
  const subdirs = [
    '',
    'app',
    'app/public',
    'framework',
    'framework/cache',
    'framework/cache/data',
    'framework/sessions',
    'framework/testing',
    'framework/views',
    'logs',
  ];
  for (const sub of subdirs) {
    const target = path.join(storageDir, sub);
    if (!fs.existsSync(target)) {
      fs.mkdirSync(target, { recursive: true });
    }
  }
}

function cleanupStalePhpProcess(pidFile) {
  try {
    if (fs.existsSync(pidFile)) {
      const oldPid = parseInt(fs.readFileSync(pidFile, 'utf8').trim(), 10);
      if (oldPid && !Number.isNaN(oldPid)) {
        try {
          execSync(`taskkill /PID ${oldPid} /T /F`, { stdio: 'ignore', windowsHide: true });
        } catch {
          // Process already dead
        }
      }
      fs.unlinkSync(pidFile);
    }
  } catch {
    // Ignore cleanup errors
  }
}

function checkPortAvailable(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, '127.0.0.1');
  });
}

async function resolvePort() {
  if (await checkPortAvailable(PREFERRED_PORT)) {
    return PREFERRED_PORT;
  }
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function waitForServer(port, timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const poll = () => {
      if (Date.now() - start > timeoutMs) {
        reject(new Error(`ShopBill local engine did not respond on port ${port} within ${timeoutMs}ms.`));
        return;
      }
      const req = http.get(`http://127.0.0.1:${port}/healthz`, (res) => {
        res.resume();
        if (res.statusCode === 200) {
          resolve();
        } else {
          setTimeout(poll, 150);
        }
      });
      req.on('error', () => setTimeout(poll, 120));
      req.setTimeout(1000, () => {
        req.destroy();
        setTimeout(poll, 120);
      });
    };
    poll();
  });
}

function startPhpServer(paths, port) {
  const publicDir = path.join(paths.backendDir, 'public');
  const serverRouter = path.join(
    paths.backendDir,
    'vendor',
    'laravel',
    'framework',
    'src',
    'Illuminate',
    'Foundation',
    'resources',
    'server.php'
  );

  const args = [];
  if (fs.existsSync(paths.phpIni)) {
    args.push('-c', paths.phpIni);
  }
  const extDir = path.join(paths.phpDir, 'ext');
  if (fs.existsSync(extDir)) {
    args.push('-d', `extension_dir=${extDir}`);
  }
  const caBundle = path.join(paths.phpDir, 'curl-ca-bundle.crt');
  if (fs.existsSync(caBundle)) {
    args.push('-d', `curl.cainfo=${caBundle}`, '-d', `openssl.cafile=${caBundle}`);
  }
  args.push('-S', `127.0.0.1:${port}`, '-t', publicDir);
  if (fs.existsSync(serverRouter)) {
    args.push(serverRouter);
  }

  const env = {
    ...process.env,
    PATH: `${paths.phpDir};${process.env.PATH || ''}`,
    LARAVEL_STORAGE_PATH: paths.storageDir,
    APP_URL: `http://127.0.0.1:${port}`,
    PHP_CLI_SERVER_WORKERS: '1',
  };

  let stderrBuf = '';
  const child = spawn(paths.phpExe, args, {
    cwd: publicDir,
    env,
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'pipe'],
  });

  if (child.pid) {
    try {
      fs.writeFileSync(paths.pidFile, String(child.pid), 'utf8');
    } catch {
      // ignore
    }
  }

  child.stderr.on('data', (chunk) => {
    stderrBuf += chunk.toString();
    if (stderrBuf.length > 4000) stderrBuf = stderrBuf.slice(-4000);
  });

  child.on('exit', (code) => {
    if (!isQuitting && code !== 0) {
      console.error('PHP backend exited unexpectedly:', code, stderrBuf);
    }
  });

  return { child, getErrorLog: () => stderrBuf };
}

function stopPhpServer(pidFile) {
  if (phpProcess && phpProcess.pid) {
    try {
      execSync(`taskkill /PID ${phpProcess.pid} /T /F`, { stdio: 'ignore', windowsHide: true });
    } catch {
      try {
        phpProcess.kill('SIGKILL');
      } catch {
        // ignore
      }
    }
    phpProcess = null;
  }
  try {
    if (pidFile && fs.existsSync(pidFile)) {
      fs.unlinkSync(pidFile);
    }
  } catch {
    // ignore
  }
}

function createApplicationMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Go to Fast Billing (POS)',
          click: () => {
            if (mainWindow) {
              mainWindow.loadURL(`http://127.0.0.1:${activePort}/billing`);
            }
          },
        },
        {
          label: 'Print Current View',
          accelerator: 'CmdOrCtrl+P',
          click: () => {
            if (mainWindow) mainWindow.webContents.print();
          },
        },
        { type: 'separator' },
        { role: 'quit', label: 'Exit ShopBill' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload', label: 'Refresh Page' },
        { role: 'forceReload', label: 'Hard Refresh' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { role: 'toggleDevTools', label: 'Developer Tools' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'About ShopBill Desktop',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'About ShopBill',
              message: 'ShopBill Desktop v1.0.0',
              detail: `Running locally on port ${activePort}\nData folder: ${app.getPath('userData')}`,
            });
          },
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindow() {
  const paths = getRuntimePaths();
  ensureStorageDirectories(paths.storageDir);
  cleanupStalePhpProcess(paths.pidFile);

  const iconPath = path.join(__dirname, 'build', 'icon.ico');
  mainWindow = new BrowserWindow({
    title: 'ShopBill - Retail Billing & POS Software',
    width: 1366,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    center: true,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#0f172a',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  createApplicationMenu();

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // Open external links (WhatsApp, Razorpay/Cashfree KYC, etc.) in system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(`http://127.0.0.1:${activePort}`) || url.startsWith('blob:')) {
      return { action: 'allow' };
    }
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Handle file downloads (CSV/Excel, PDF receipts) cleanly to Downloads folder
  mainWindow.webContents.session.on('will-download', (event, item) => {
    const downloadsDir = app.getPath('downloads');
    const filename = item.getFilename();
    const defaultPath = path.join(downloadsDir, filename);
    item.setSaveDialogOptions({
      title: 'Save ShopBill Export',
      defaultPath,
    });
  });

  await mainWindow.loadFile(path.join(__dirname, 'splash.html'));

  try {
    if (!fs.existsSync(paths.phpExe)) {
      throw new Error(`PHP runtime not found at: ${paths.phpExe}`);
    }
    if (!fs.existsSync(path.join(paths.backendDir, 'public', 'index.html'))) {
      throw new Error(`Built frontend not found at: ${path.join(paths.backendDir, 'public', 'index.html')}`);
    }

    activePort = await resolvePort();
    const { child, getErrorLog } = startPhpServer(paths, activePort);
    phpProcess = child;

    await waitForServer(activePort, 15000);
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.loadURL(`http://127.0.0.1:${activePort}`);
    }
  } catch (err) {
    const msg = err?.message || String(err);
    console.error('ShopBill startup error:', msg);
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.webContents.executeJavaScript(
        `window.__showBootError && window.__showBootError(${JSON.stringify(msg)});`
      );
    }
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

app.on('before-quit', () => {
  isQuitting = true;
  const { pidFile } = getRuntimePaths();
  stopPhpServer(pidFile);
});

app.on('window-all-closed', () => {
  isQuitting = true;
  const { pidFile } = getRuntimePaths();
  stopPhpServer(pidFile);
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
