//@ts-check
import vscode from 'vscode';
/** @type { vscode.ExtensionTerminalOptions[ 'pty' ] | undefined } */
let _pty;
/** @type { vscode.Terminal | undefined } */
let _terminal;
/** @type { vscode.EventEmitter<string> | undefined } */
let _writeEmitter;
/** @type { Promise<{ terminal: vscode.Terminal; writeEmitter: vscode.EventEmitter<string> }> | undefined } */
let _terminalPromise;

const resetTerminalState = () => {
    _writeEmitter?.dispose();
    _writeEmitter = undefined;
    _pty = undefined;
    _terminal = undefined;
    _terminalPromise = undefined;
};

/** @returns { Promise<{ terminal: vscode.Terminal; writeEmitter: vscode.EventEmitter<string>; }> } */
export const getTerminal = async () => {
    if (_terminal && _writeEmitter) {
        return { terminal: _terminal, writeEmitter: _writeEmitter };
    }

    if (_terminalPromise) {
        return _terminalPromise;
    }

    _terminalPromise = (async () => {
        const writeEmitter = new vscode.EventEmitter();
        _writeEmitter = writeEmitter;

        /** @type { (value: void) => void } */
        let readyResolver;
        const readyPromise = new Promise(resolve => {
            readyResolver = resolve;
        });

        /** @type { vscode.ExtensionTerminalOptions[ 'pty' ] } */
        const pty = {
            onDidWrite: writeEmitter.event,
            open: () => readyResolver(),
            close: () => {
                if (_terminal === terminal)
                    resetTerminalState();
            },
            handleInput: data =>
                writeEmitter.fire(data === '\r' ? '\r\n' : data)
        };
        _pty = pty;

        const terminal = vscode.window.createTerminal({
            name: 'Lev-script interpreter',
            pty
        });
        _terminal = terminal;
        terminal.show();

        await readyPromise;

        // If the terminal closed while waiting for open(), recreate once
        if (_terminal !== terminal || !_writeEmitter) {
            _terminalPromise = undefined;
            return getTerminal();
        }

        _terminalPromise = undefined;
        return { terminal, writeEmitter: _writeEmitter };
    })();

    return _terminalPromise;
};
let _isDisposingTerminal = false;

export const disposeTerminal = () => {
    if (_isDisposingTerminal) return;
    _isDisposingTerminal = true;

    const terminalToDispose = _terminal;
    const emitterToDispose = _writeEmitter;

    _terminal = undefined;
    _writeEmitter = undefined;
    _pty = undefined;
    _terminalPromise = undefined;

    emitterToDispose?.dispose();
    if (terminalToDispose && terminalToDispose.exitStatus === undefined) {
        terminalToDispose.dispose();
    }

    _isDisposingTerminal = false;
};

/** @param {vscode.Terminal} closedTerminal */
export const onDisposedTerminal = closedTerminal => {
    if (closedTerminal === _terminal)
        disposeTerminal();
};