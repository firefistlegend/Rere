//! Cầu nối giữa app và thư viện TinyASR: nhận âm thanh từng mẩu, trả về từng câu kèm giờ của từng chữ.
#![deny(clippy::all)]

use napi::bindgen_prelude::*;
use napi_derive::napi;
use tinyasr::{Models, Transcription, DEFAULT_BEAM};

#[napi(object)]
pub struct Word {
    pub text: String,
    /// Giây, tính từ mẫu âm thanh đầu tiên được đưa vào.
    pub start: f64,
    pub end: f64,
}

#[napi]
pub struct Engine {
    models: &'static Models,
}

#[napi]
impl Engine {
    /// Model được giữ tới khi tiến trình chép lời tắt, nên các lượt nghe mượn thẳng mà không cần đếm ai còn dùng.
    #[napi(constructor)]
    pub fn new(model: String, vad: String, threads: u32) -> Result<Self> {
        let mut models = Models::load_file(model, vad).map_err(Error::from_reason)?;
        models.set_threads(threads as usize);
        Ok(Engine { models: Box::leak(Box::new(models)) })
    }

    #[napi]
    pub fn listen(&self) -> Result<Listener> {
        let inner = Transcription::new(self.models, "vi", DEFAULT_BEAM).map_err(Error::from_reason)?;
        Ok(Listener { inner })
    }
}

/// Một bản ghi đang được nghe.
#[napi]
pub struct Listener {
    inner: Transcription<'static>,
}

#[napi]
impl Listener {
    #[napi]
    pub fn push(&mut self, samples: Float32Array) {
        self.inner.push(&samples);
    }

    /// Hết âm thanh: những chữ còn chờ sẽ được trả ra.
    #[napi]
    pub fn finish(&mut self) {
        self.inner.finish();
    }

    /// Câu kế tiếp, hoặc null khi cần thêm âm thanh.
    #[napi]
    pub fn next(&mut self) -> Option<Vec<Word>> {
        let words = self.inner.next()?;
        Some(words.into_iter().map(|word| Word { text: word.text, start: word.start.into(), end: word.end.into() }).collect())
    }
}
