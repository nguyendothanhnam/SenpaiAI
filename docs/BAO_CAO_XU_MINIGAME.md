# Xu minigame — 05/12/2026

## Nguyên nhân đã xác minh

- `GameCard.tsx` hiển thị `game.reward` và bản dịch “Xu mẫu/ván”. Đây là số minh họa trong catalog, không phải phần thưởng từ máy chủ.
- Web lưu kết quả qua `saveSession`/`saveArcadeRound`; Expo qua `gameStore.record`. Cả hai chưa gọi sổ giao dịch `PointTransaction` hay cộng `UserGameProfile.points_balance` như bài hằng ngày.
- Khi kiểm tra tích hợp ví, phát hiện thêm số dư ORM có thể cũ dù truy vấn đã khóa dòng. Test tái hiện giữ đối tượng ở 10, thay số dư DB thành 50 rồi thưởng 7: trước sửa ghi **17**, sau sửa ghi đúng **57**. Đã sửa bằng cách flush thay đổi đang chờ rồi nạp lại dòng dưới khóa.

## Hành vi mới

- **9 minigame dùng engine chung trên web và Expo**: Kanji rơi, nối từ, mật mã Kana, chuỗi nhớ, đấu từ, ghép từ, tìm từ, ninja và nét khuyết. Hoàn thành hoặc kết thúc tự nhiên có ít nhất một lần đúng sẽ nhận xu. Thoát giữa ván và ván không có lần đúng không nhận xu.
- Thưởng **5 xu tham gia + 2 xu/lần đúng, tính tối đa 5 lần + 5 xu nếu đúng ít nhất 5 lần và không sai**. Tối đa **20 xu/ván**. Mỗi trò giữ cách đếm lần đúng của engine hiện có; điểm ván không được đổi trực tiếp sang xu.
- Mặc định tối đa **100 xu/ngày**, cấu hình `MINIGAME_DAILY_COIN_CAP`; đặt `0` để tắt thưởng. Ngày tính theo `APP_TIMEZONE`, mặc định `Asia/Ho_Chi_Minh`. Bắt đầu ván trước nửa đêm nhưng nhận sau nửa đêm được tính vào ngày nhận.
- Xu vào **đúng ví và sổ giao dịch của bài hằng ngày**, dùng được trong cửa hàng. Không tự hoàn thành nhiệm vụ hằng ngày, không tăng chuỗi ngày của bài hằng ngày. XP và kỷ lục cục bộ vẫn giữ nguyên.
- Trang trò chơi có khối số dư ví, xu đã nhận/còn nhận được trong ngày, quy tắc và liên kết cửa hàng. Thẻ trò chơi không còn hứa số “xu mẫu”. Màn kết quả hiển thị xu đã nhận, chi tiết thưởng và số dư được máy chủ xác nhận; phần bị giới hạn chỉ hiện khi có.
- Quiz và thẻ nhớ trong catalog hiện là **lối tắt sang chức năng ôn tập**, không dùng engine minigame. Đã bỏ nhãn thưởng giả trên hai thẻ này; **không bổ sung cơ chế thưởng xu cho Quiz/thẻ nhớ trong đợt sửa này**.

## Cách ghi nhận và xử lý mất mạng

1. Đăng nhập và đăng ký lượt chơi với máy chủ; mã lượt được gắn với chủ sở hữu, trò chơi, cấp độ và thời điểm bắt đầu. Chỉ đăng ký cấp hiện tại hoặc dễ hơn.
2. Chỉ gửi yêu cầu nhận thưởng sau khi engine kết thúc ván. Máy chủ tự tính số xu, không nhận trường số xu từ client; kiểm tra số đếm, thời lượng không vượt thời gian thực và hạn nhận 2 giờ.
3. Khóa tài khoản để tuần tự hóa nhận thưởng/giới hạn ngày; khóa và nạp mới số dư ví. Mã giao dịch `minigame:<receipt>` duy nhất. Lưu kết quả và giao dịch trong cùng transaction. Nhận lại cùng lượt trả lại kết quả cũ cùng số dư ví hiện tại.
4. Gửi mã lượt của tài khoản khác trả **404**. Đổi tài khoản lúc bắt đầu bị từ chối. Bắt đầu lượt mới đóng lượt cũ chưa gửi kết quả, không tự thưởng xu.
5. Trước khi gửi kết quả, lưu yêu cầu chờ theo tài khoản trong localStorage/AsyncStorage. Mất phản hồi không báo “đã nhận”; nút thử lại và sự kiện kết nối/app hoạt động gửi lại **cùng mã lượt**. Gửi xong yêu cầu cũ rồi mới đăng ký lượt mới.
6. Không đăng ký được lượt thì vẫn cho chơi ôn tập và ghi rõ ván này không nhận xu. Có kết quả chờ nhận vẫn chơi ôn tập tiếp được. Nếu thiết bị không lưu được nhưng mạng còn hoạt động, vẫn thử xác nhận trực tiếp; khi cả lưu trữ và mạng lỗi, chỉ giữ yêu cầu trong bộ nhớ của lần mở hiện tại.

**Giới hạn kỹ thuật:** engine chạy trên thiết bị và báo số lần đúng/sai; chưa có hệ thống máy chủ phát lại toàn bộ thao tác để chứng minh từng đáp án. Mã lượt, kiểm tra tính nhất quán, khóa và giới hạn ngày chống nhận lặp/cộng vô hạn qua API này, **không phải bảo đảm chống bot hay client bị sửa**. Không dùng cơ chế này cho tiền có giá trị thanh toán.

## Dữ liệu và tương thích

- Migration **0033**, sau 0032, chỉ thêm bảng/index/constraint; kiểm tra tồn tại trước khi tạo. Test gọi `upgrade()` hai lần đạt. Startup không tự tạo bảng thưởng thay migration.
- Đã sao lưu toàn bộ PostgreSQL tại `tmp/minigame-coins-schema-20261205T084543Z/database.dump` rồi áp dụng 0033.
- Đối chiếu số bản ghi và SHA-256 trước/sau: **35 tài liệu, 4 hồ sơ ví, 23 giao dịch và 35 nhiệm vụ giữ nguyên**. Không seed lại, không xóa, không cộng xu bù giả cho các ván cũ.
- Thêm API dưới cả `/api/minigames/rewards` và alias gốc; giữ API ví/daily/game cũ. Expo cũ tiếp tục dùng API cũ, bản mới có luồng nhận thưởng.
- Bản ghi thưởng thuộc tài khoản, FK `ON DELETE CASCADE`, được đưa vào danh mục xuất dữ liệu cá nhân và xóa khi xóa tài khoản. Xóa tiến độ học không xóa lịch sử nhận thưởng để tránh đặt lại giới hạn ngày.
- Backend cục bộ cổng 8000 đã được khởi động lại để nạp API mới. `.env` không đổi; khi chạy kiểm tra không bật seed hoặc lịch nhắc tự động.
- Không thêm thư viện. Nhãn vi/en dùng chung cho web và Expo; giao diện dùng token theme hiện có.

## File thay đổi trong đợt này

Backend:

- `backend/app/api/minigame_rewards.py` — đăng ký lượt, nhận thưởng, xem giới hạn.
- `backend/app/services/minigame_rewards.py` — quy tắc thưởng, khóa, sở hữu và chống nhận trùng.
- `backend/app/services/rewards_service.py` — nạp mới số dư dưới khóa.
- `backend/app/models/database.py` — model lượt thưởng.
- `backend/alembic/versions/0033_minigame_rewards.py` — schema mới.
- `backend/app/core/config.py`, `backend/env.example` — cấu hình giới hạn ngày.
- `backend/app/main.py` — đăng ký route, loại bảng thưởng khỏi tự tạo khi startup.
- `backend/app/api/auth.py` — xóa bản ghi thưởng cùng tài khoản.
- `backend/app/services/personal_export.py`, `backend/app/data/personal_export_labels.json` — xuất dữ liệu cá nhân và nhãn cột.
- `backend/scripts/verify_minigame_rewards.py` — kiểm tra PostgreSQL trong transaction luôn rollback.
- `backend/tests/test_minigame_rewards.py`, `backend/tests/test_rewards.py` — test mới và hồi quy ví.

Web và mã dùng chung:

- `shared-games/reward-client.ts` — hàng đợi nhận thưởng theo tài khoản và transport dùng chung.
- `shared-games/tests/coin-rewards.test.mjs` — test mất phản hồi, gửi lại, lưu trữ và cách ly tài khoản.
- `frontend/src/features/minigames/useRoundCoins.ts` — trạng thái nhận thưởng và cập nhật cache ví.
- `frontend/src/components/minigames/CoinReward.tsx`, `CoinOverview.tsx`, `minigames.css` — giao diện thưởng và tổng quan.
- `frontend/src/components/minigames/GameFrame.tsx` — nối đăng ký/kết thúc ván với thưởng.
- `frontend/src/components/gameHub/GameCard.tsx`, `GameHubContent.tsx`, `frontend/src/features/gameHub/catalog.ts` — bỏ xu mẫu, cập nhật trang trò chơi.
- `frontend/src/i18n/locales/vi/common.json`, `frontend/src/i18n/locales/en/common.json` — bản dịch dùng chung.
- `frontend/tests/minigame-coins.test.mjs`, `frontend/tests/gameHub.test.mjs` — kiểm tra giao diện và hồi quy catalog.
- `frontend/tests/fixtures/minigame-coins-review.html`, `frontend/tests/minigame-coins-browser.mjs` — kịch bản trình duyệt với phản hồi API mô phỏng rõ ràng.

Expo — **có ảnh hưởng ứng dụng di động**:

- `mobile/src/screens/MiniGameScreen.tsx`, `MiniGamesScreen.tsx` — nhận thưởng sau ván và xem ví/giới hạn.
- `mobile/src/features/minigames/useRoundCoins.ts` — API, AsyncStorage và thử lại khi app hoạt động.
- `mobile/src/components/minigames/CoinReward.tsx`, `CoinOverview.tsx` — giao diện native.
- `mobile/tests/minigame-coins.test.ts`, `minigame-coins-ui.test.ts`, `minigames-catalog.test.ts` — transport, hook, giao diện và hồi quy điều hướng.

## Kết quả kiểm tra thực tế

| Kiểm tra | Kết quả |
| --- | --- |
| Backend: thưởng minigame + ví + daily + xuất dữ liệu | **75 passed** |
| Engine và client nhận thưởng dùng chung | **90 passed** |
| Toàn bộ test Expo | **194 passed** |
| Component thưởng web vi/en và hồi quy Game Hub | Đạt |
| Kiểm tra khóa dịch web/Expo | Đạt |
| TypeScript web/Expo và lint các file TS/TSX đã sửa | Đạt |
| Build web production | Đạt; còn cảnh báo kích thước bundle/Browserslist cũ |
| PostgreSQL thật: ví, nhận trùng, tài khoản khác, giới hạn 100 xu | Đạt; **toàn bộ dữ liệu kiểm tra rollback**, số bản ghi sau kiểm tra không đổi |
| API mới trên backend cục bộ | Đã nạp đủ 3 đường dẫn dưới `/api/minigames/rewards` |
| Chrome: chơi ván Kanji rơi thật trên giao diện, mất mạng lúc nhận, gửi lại, số dư 40 → 60 | Đạt với API fixture; quyết định ghi ví kiểm tra riêng bằng backend/PostgreSQL |
| Chrome: màn kết quả 320/390/768/1440 px, sáng/tối, vi/en | Đạt, không tràn ngang |
| Expo: render sáng/tối vi/en, retry và làm mới query ví | Đạt bằng react-test-renderer |
| Android/iPhone thật | **Chưa kiểm tra: môi trường không có thiết bị** |

Artifacts: `tmp/minigame-coins-ui/` (ảnh và kết quả trình duyệt), `tmp/minigame-coins-postgresql.json`, `tmp/minigame-coins-mobile-tests.log`. Cảnh báo deprecation Pydantic/SQLAlchemy/react-test-renderer hiện có không làm test thất bại.

Không còn lỗi đã biết trong luồng thưởng 9 minigame đã kiểm tra. Chưa xác minh thực tế mọi trò trên thiết bị Android/iPhone và chưa làm cơ chế chống sửa client toàn diện. **Không có quyết định bắt buộc đang chờ**; giới hạn 100 xu/ngày hiện là mặc định có thể đổi qua cấu hình. Việc thưởng thêm cho hai lối tắt Quiz/thẻ nhớ cần một phạm vi riêng để gắn với đúng lượt học được chấm.
