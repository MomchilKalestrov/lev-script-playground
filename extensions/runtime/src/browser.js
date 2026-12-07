//@ts-check
import { evaluate, evaluatedModules } from 'lev-script';
import * as vscode from 'vscode';

import { disposeTerminal, getTerminal, onDisposedTerminal } from './terminal.js';
import { RuntimeFileSystemWrapper } from './fs.js';
import { Path as PathShim } from './path.js';

const decoder = new TextDecoder();

/** @typedef {{ [ key: string ]: string | tree }} tree */

/**
 * @param {vscode.Uri} start
 * @returns {Promise<tree>}
 */
const getTree = async start =>
    Object.fromEntries(
        await Promise.all(
            (await vscode.workspace.fs.readDirectory(start))
                .map(async ([name, type]) => {
                    const fullPath = vscode.Uri.joinPath(start, name);

                    return type === vscode.FileType.Directory
                        ? [name, await getTree(fullPath)]
                        : [
                            name,
                            decoder.decode(await vscode.workspace.fs.readFile(fullPath))
                        ];
                })
        )
    );

const runProject = async () => {
    if (!vscode.workspace.workspaceFolders) return;
    
    const tree = await getTree(vscode.workspace.workspaceFolders[0].uri);

    const path = new PathShim();
    /** @type { Exclude<Parameters<typeof evaluate>[ 1 ], undefined> } */
    const fs = /** @type { any } */(new RuntimeFileSystemWrapper(tree));

    const { terminal, writeEmitter } = await getTerminal();

    let originalDescriptors = Object.getOwnPropertyDescriptor(console, 'log');
    let originalLog = console.log;
    /** @param  {...any} args */
    const replacement = (...args) => {
        originalLog?.(args);
        for (const arg of args)
            writeEmitter.fire(String(arg) + '\r\n');
    };

    Object.defineProperty(console, 'log', {
        configurable: true,
        writable: true,
        value: replacement
    });

    evaluatedModules.clear();
    writeEmitter.fire('\x1b[2J\x1b[3J\x1b[H');
    
    try {
        evaluate('/src/main.lv', fs, path);
    } catch (error) {
        console.log('Error: ' + (error instanceof Error ? error.message : String(error)));
        console.error(error);
    }
    
    if (originalDescriptors) Object.defineProperty(console, 'log', originalDescriptors);
};

/** @param { vscode.ExtensionContext } context */
export const activate = context => {
    context.subscriptions.push(
        vscode.window.onDidCloseTerminal(onDisposedTerminal),
        vscode.commands.registerCommand('lv-runtime.runProject', runProject)
    );
};
export const deactivate = () => disposeTerminal();
