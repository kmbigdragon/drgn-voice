# drgn voice

Ứng dụng phòng thoại: giọng nói, push-to-talk, lọc ồn, camera và chia sẻ màn hình đến 2K 60 FPS. Có bản web và bản máy tính (Electron). Backend ở `BE/Private/drgn-voice-api`.

Monorepo pnpm:

| Thư mục | Gói | Nội dung |
|---|---|---|
| `packages/core` | `@drgn/core` | Phần dùng chung, không phụ thuộc giao diện: protobuf, REST đăng nhập, gateway WebSocket, WebRTC (`media/link.ts`), kế hoạch simulcast (`media/layers.ts`), phiên đăng nhập, hợp đồng với app máy tính (`desktop.ts`) |
| `apps/web` | `@drgn/web` | Giao diện React 19 + Mantine 9 + Tailwind CSS 4, font Google Sans tự host |
| `apps/desktop` | `@drgn/desktop` | Vỏ Electron: mở web app từ máy chủ, thêm push-to-talk toàn cục, chọn màn hình/cửa sổ, khay hệ thống |
| `native/voice-dsp` | | Bộ lọc âm thanh C++ (RNNoise, cổng giọng nói) build sang WebAssembly |

## Chạy bản web

```sh
pnpm install
pnpm dev        # http://localhost:5173, proxy /api và /ws sang API_URL (mặc định http://localhost:8080)
```

Cần chạy backend trước (xem README của `drgn-voice-api`).

## Bản máy tính

App mở thẳng máy chủ được cố định lúc build, người dùng không phải nhập gì. Đặt địa chỉ trong `apps/desktop/.env` (mẫu ở `.env.example`):

```sh
DRGN_SERVER=https://voice.example.com
```

Dùng đúng địa chỉ mở trên trình duyệt. Biến môi trường `DRGN_SERVER` khi build được ưu tiên hơn file `.env`.

```sh
pnpm dev               # web ở :5173
pnpm dev:desktop       # Electron trỏ vào :5173 (đổi bằng DRGN_URL, chỉ khi chưa đóng gói)
pnpm build:desktop     # bộ cài vào apps/desktop/release (Windows: NSIS, macOS: dmg, Linux: AppImage)
```

Electron dùng chung cookie, WebSocket và WebRTC với bản web vì nó mở chính trang của máy chủ. Những gì bản máy tính có thêm:

- Push-to-talk khi đang ở app khác (hook bàn phím/chuột cấp hệ thống qua `uiohook-napi`, chỉ quan sát chứ không chặn phím). Nhận cả nút chuột giữa và hai nút bên (Chuột 3/4/5).
- Cửa sổ chọn màn hình hoặc cửa sổ để chia sẻ. Trên Windows có thể kèm âm thanh hệ thống.
- Đóng cửa sổ thì app thu xuống khay, cuộc gọi vẫn tiếp tục. Thoát hẳn bằng menu khay.
- Mất kết nối khi mở app thì hiện trang báo lỗi và tự thử lại sau mỗi 10 giây.

Bảo mật: `contextIsolation`, `sandbox`, không có Node trong trang. Trang chỉ được điều hướng trong origin của máy chủ (liên kết ngoài mở bằng trình duyệt). Quyền micro, camera, chia sẻ màn hình và thông báo chỉ cấp cho origin đó.

## Lệnh

| Lệnh | Việc |
|---|---|
| `pnpm build` | Kiểm tra kiểu và build web ra `apps/web/dist` |
| `pnpm typecheck` | Kiểm tra kiểu cả ba gói |
| `pnpm lint` | oxlint |
| `pnpm proto` | Sinh lại `packages/core/src/proto/voice_pb.ts` từ `voice.proto` của backend (cần `protoc`) |
| `pnpm dsp` | Build lại bộ lọc âm thanh sang WebAssembly (cần Emscripten `emcc`); kết quả `apps/web/src/media/dsp/voice-dsp.wasm` đã được commit |

## Lưu ý

- Ngoài `localhost`, micro, camera và chia sẻ màn hình chỉ chạy qua HTTPS (cả trên trình duyệt lẫn app máy tính).
- Bản web chỉ nhận phím push-to-talk khi tab đang được chọn; muốn nhận phím ở mọi nơi thì dùng app máy tính.
- Nếu game hoặc app đang chạy với quyền Administrator, Windows không cho hook thấy phím bấm trong đó; khi ấy cũng phải chạy drgn voice bằng quyền Administrator. Trên macOS cần cấp quyền Accessibility (Trợ năng) cho app.
- Chia sẻ kèm âm thanh không bao giờ chứa tiếng của chính drgn voice (giọng trong phòng, âm thanh màn hình người khác), nên không có vọng tiếng hay vòng lặp khi hai người cùng chia sẻ. App xin `restrictOwnAudio` và kiểm tra lại trên track thu được. Nếu trình duyệt không hỗ trợ việc này khi chia sẻ cả màn hình hoặc cửa sổ, app bỏ phần âm thanh và báo cho người chia sẻ. Chia sẻ một tab thì chỉ lấy âm thanh của tab đó. Trên app máy tính, âm thanh hệ thống chỉ có trên Windows.
- Đang chia sẻ có thể bấm "Đổi nguồn" để chuyển sang màn hình hoặc cửa sổ khác mà không ngắt luồng; hủy chọn thì giữ nguồn cũ.
- App chưa có tự cập nhật và chưa ký số (Windows SmartScreen sẽ cảnh báo khi cài).
