// user_info 쿠키(base64 JSON)에 담겨 오는 세션 정보
// backend `auth_schema.SessionOut`(`auth_token.create_jwt_token()`이 만든다)과 1:1.
// 필드를 늘리려면 SessionOut 부터 고치고 여기도 같이 고칠 것.
export interface UserInfo {
  auth_type: string;
  id: number;
  user_nickname: string;
  created_at: string | null;
}

// GET api/user/me 응답의 data
// 백엔드 `user_schema.UserOut`과 1:1. 백엔드가 response_model로 강제하므로
// 여기 없는 필드는 애초에 내려오지 않는다 (필드를 늘리려면 UserOut부터 고칠 것).
export interface UserDetail {
  id: number;
  email: string;
  name: string;
  profile_image: string | null;
  created_at: string | null;
}
