export function createReadState(data) { return { data, loaded: false, loading: false, error: null, cause: undefined }; }
export function pendingRead(state) { return { ...state, loading: true, error: null, cause: undefined }; }
export function successfulRead(data) { return { data, loaded: true, loading: false, error: null, cause: undefined }; }
/** `cause`: the failure as thrown, so its HTTP status and Host code can be classified. */
export function failedRead(state, error, cause) { return { ...state, loading: false, error, cause }; }
