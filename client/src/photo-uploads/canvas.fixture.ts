import {beforeEach, vi} from 'vitest'

// jsdom omits browser image decoding and canvas. These existing tests
// exercise requests and recovery. The Chrome walkthrough checks real bytes.
beforeEach(() => {
  vi.stubGlobal('createImageBitmap', async () => ({width: 320, height: 240, close() {}}))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage() {}, fillRect() {},
  } as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => {
    callback(new Blob(['prepared'], {type: 'image/jpeg'}))
  })
})
