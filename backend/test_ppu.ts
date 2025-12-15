async function test() {
    try {
        // Dynamic import for ESM package in CJS environment
        const { PaddleOcrService } = await import('ppu-paddle-ocr');
        console.log('PaddleOcrService imported:', PaddleOcrService);
        
        const ocr = new PaddleOcrService();
        console.log('OCR instance created');
    } catch (e) {
        console.error('Error:', e);
    }
}

test();
