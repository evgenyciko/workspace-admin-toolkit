const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function status(err) {
  return Number(err?.code || err?.status || err?.response?.status) || 0;
}

function errMessage(err) {
  return (
    err?.response?.data?.error_description ||
    err?.errors?.[0]?.message ||
    err?.response?.data?.error?.message ||
    err?.message ||
    String(err)
  );
}

// Turns common Google / Cloudflare errors into a plain-language next step.
function hintFor(message) {
  const m = message.toLowerCase();
  if (m.includes('unauthorized_client'))
    return 'Domain-wide delegation is missing, or one of the scopes is not added. See README, step 4.';
  if (m.includes('invalid_grant'))
    return 'Check GOOGLE_ADMIN_EMAIL in .env: it must be a real admin user of this Workspace. Also check that your computer clock is correct.';
  if (m.includes('has not been used') || m.includes('is disabled') || m.includes('api not enabled'))
    return 'Turn on the API in Google Cloud Console (README, step 2), wait 2 minutes, then try again.';
  if (m.includes('not authorized to access this resource'))
    return 'GOOGLE_ADMIN_EMAIL must be a super admin account.';
  if (m.includes('key file not found'))
    return 'Put the service account key in this folder and name it service-account.json (README, step 3).';
  if (m.includes('cloudflare') && (m.includes('authentication') || m.includes('invalid') || m.includes('403') || m.includes('401')))
    return 'Check CF_API_TOKEN in .env and its permissions (README, step 5).';
  if (m.includes('enotfound') || m.includes('fetch failed') || m.includes('econnreset') || m.includes('timeout'))
    return 'Check your internet connection and try again.';
  if (m.includes('quota') || m.includes('rate limit'))
    return 'Google is limiting requests. Wait a few minutes and run it again; finished items are skipped.';
  return '';
}

function explain(err) {
  const message = errMessage(err);
  return { message, hint: hintFor(message) };
}

// Retries temporary errors (rate limits, server errors) with a growing delay.
async function withRetry(fn, tries = 4) {
  let delay = 1500;
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const code = status(err);
      const temporary = code === 429 || code >= 500 || /rate limit|quota|backend error/i.test(errMessage(err));
      if (!temporary || attempt >= tries) throw err;
      await sleep(delay);
      delay *= 2;
    }
  }
}

module.exports = { sleep, status, errMessage, explain, withRetry };
