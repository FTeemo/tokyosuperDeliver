const ocr = require('@paddlejs-models/ocr');

async function test() {
    try {
        console.log('Imports:', ocr);
        if (ocr.init) {
            await ocr.init();
            console.log('Init success');
        }
    } catch (e) {
        console.error('Error:', e);
    }
}

test();
