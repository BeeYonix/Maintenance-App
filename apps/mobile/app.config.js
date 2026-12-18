const fs = require('node:fs');
const path = require('node:path');
const base = require('./app.json');

module.exports = () => {
  const expo = { ...base.expo, android: { ...base.expo.android } };
  const googleServices = path.join(__dirname, 'google-services.json');
  if (fs.existsSync(googleServices)) expo.android.googleServicesFile = './google-services.json';
  return { expo };
};
