const fs = require('fs');
const { google } = require('googleapis');

const SCOPES = {
  domain: 'https://www.googleapis.com/auth/admin.directory.domain',
  user: 'https://www.googleapis.com/auth/admin.directory.user',
  siteVerification: 'https://www.googleapis.com/auth/siteverification',
};

function readKey(cfg) {
  if (!fs.existsSync(cfg.keyFile)) throw new Error(`Key file not found: ${cfg.keyFile}`);
  let key;
  try {
    key = JSON.parse(fs.readFileSync(cfg.keyFile, 'utf8'));
  } catch {
    throw new Error('The key file is not valid JSON. Download it again from Google Cloud.');
  }
  if (key.type !== 'service_account' || !key.client_email || !key.private_key) {
    throw new Error('The key file is not a service account key. Download a JSON key for a service account.');
  }
  return key;
}

// Each command asks only for the scopes it needs.
function makeAuth(cfg, scopes) {
  if (!cfg.adminEmail) throw new Error('GOOGLE_ADMIN_EMAIL is empty in .env');
  const key = readKey(cfg);
  return new google.auth.JWT({
    email: key.client_email,
    key: key.private_key,
    scopes,
    subject: cfg.adminEmail,
  });
}

function directory(cfg, scopes) {
  return google.admin({ version: 'directory_v1', auth: makeAuth(cfg, scopes) });
}

function siteVerification(cfg) {
  return google.siteVerification({ version: 'v1', auth: makeAuth(cfg, [SCOPES.siteVerification]) });
}

module.exports = { SCOPES, readKey, directory, siteVerification };
