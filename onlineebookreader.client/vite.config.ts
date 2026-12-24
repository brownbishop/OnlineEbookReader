
import tailwindcss from '@tailwindcss/vite';
import plugin from '@vitejs/plugin-react';
import child_process from 'child_process';
import fs from 'fs';
import path from 'path';
import { env } from 'process';
import { defineConfig } from 'vite';

/** The development server's HTTPS certificate, created with the dotnet CLI the first time. */
function devCertificate() {
    const baseFolder =
        env.APPDATA !== undefined && env.APPDATA !== ''
            ? `${env.APPDATA}/ASP.NET/https`
            : `${env.HOME}/.aspnet/https`;

    const certificateName = "onlineebookreader.client";
    const certFilePath = path.join(baseFolder, `${certificateName}.pem`);
    const keyFilePath = path.join(baseFolder, `${certificateName}.key`);

    if (!fs.existsSync(baseFolder)) {
        fs.mkdirSync(baseFolder, { recursive: true });
    }

    if (!fs.existsSync(certFilePath) || !fs.existsSync(keyFilePath)) {
        if (0 !== child_process.spawnSync('dotnet', [
            'dev-certs',
            'https',
            '--export-path',
            certFilePath,
            '--format',
            'Pem',
            '--no-password',
        ], { stdio: 'inherit', }).status) {
            throw new Error("Could not create certificate.");
        }
    }

    return { key: fs.readFileSync(keyFilePath), cert: fs.readFileSync(certFilePath) };
}

const target = env.ASPNETCORE_HTTPS_PORT ? `https://localhost:${env.ASPNETCORE_HTTPS_PORT}` :
    env.ASPNETCORE_URLS ? env.ASPNETCORE_URLS.split(';')[0] : 'https://localhost:7291';

// https://vitejs.dev/config/
export default defineConfig(({ command }) => ({
    base: '/',
    plugins: [plugin(), tailwindcss()],
    resolve: {
        alias: {
            '@': path.resolve(__dirname, "./src"),
        }
    },
    server: {
        proxy: {
            '^/api': {
                target,
                secure: false
            },
            '^/swagger': {
                target,
                secure: false,
            }
        },
        port: parseInt(env.DEV_SERVER_PORT || '55942'),
        https: command === 'serve' ? devCertificate() : undefined,
    }
}))
