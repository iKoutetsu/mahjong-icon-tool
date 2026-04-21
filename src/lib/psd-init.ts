import { initializeCanvas } from "ag-psd";

let initialized = false;

export function ensurePsdInit() {
  if (initialized) return;
  initialized = true;
  initializeCanvas(
    ((width: number, height: number) => {
      const data = new Uint8ClampedArray(width * height * 4);
      return {
        width,
        height,
        getContext: () => {
          const mkImgData = (w: number, h: number) => ({
            data: new Uint8ClampedArray(w * h * 4),
            width: w,
            height: h,
          });
          return {
            canvas: { width, height },
            createImageData: (w: number, h: number) => mkImgData(w, h),
            drawImage: () => {},
            getImageData: (_x: number, _y: number, w: number, h: number) =>
              mkImgData(w, h),
            putImageData: () => {},
            fillRect: () => {},
            clearRect: () => {},
            save: () => {},
            restore: () => {},
            setTransform: () => {},
            createPattern: () => null,
            globalAlpha: 1,
            globalCompositeOperation: "source-over",
          };
        },
        toBuffer: () => Buffer.from(data.buffer),
      };
    }) as unknown as Parameters<typeof initializeCanvas>[0],
    ((width: number, height: number) => ({
      data: new Uint8ClampedArray(width * height * 4),
      width,
      height,
    })) as Parameters<typeof initializeCanvas>[1],
  );
}
