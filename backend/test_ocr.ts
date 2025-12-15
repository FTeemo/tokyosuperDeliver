// @ts-ignore
const Ocr = require('@gutenye/ocr-node').default;

async function test() {
    try {
        const ocr = await Ocr.create();
        console.log('OCR instance:', ocr);
    } catch (e) {
        console.error('Error:', e);
    }
}

test();
