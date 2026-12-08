#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ -e .env.production ]; then
  echo '.env.production already exists; leaving it unchanged' >&2
  exit 1
fi
umask 077
cp deploy.env.example .env.production
sed -i "s/replace_with_random_hex/$(openssl rand -hex 32)/" .env.production
sed -i "s/replace_with_different_random_hex/$(openssl rand -hex 32)/" .env.production
sed -i "s/replace_with_at_least_32_random_characters/$(openssl rand -hex 32)/" .env.production
sed -i "s/replace_with_another_32_random_characters/$(openssl rand -hex 32)/" .env.production
echo 'Generated VPS secrets in .env.production; set SMTP_URL and MAIL_FROM before starting the API.'
