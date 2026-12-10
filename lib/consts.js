class PermError extends Error {}
const bcrypt = require('bcryptjs');

module.exports = {
  PermError,
  bcrypt,
  SESSION_SECRET: process.env.SESSION_SECRET || 'dev-secret-cambiar',
};
