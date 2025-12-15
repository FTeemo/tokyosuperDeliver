async function test() {
    try {
        const { PaddleOcrService } = await import('ppu-paddle-ocr');
        console.log('PaddleOcrService imported:', PaddleOcrService);
        
        const ocr = new PaddleOcrService();
        console.log('OCR instance created');
    } catch (e) {
        console.error('Error:', e);
    }
}

test();
