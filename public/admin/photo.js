// 本文ツールバーの画像ボタンを「カメラロールを直接開く」動作に置き換える。
// 選んだ画像は Sveltia の addFile で記事の下書きに追加し、記事と同じコミットで保存される。
// 動画も選べる。短い動画（VIDEO.maxSeconds 秒まで）はブラウザの中で小さく変換してから追加する。
// 保存先は config.yml の uploads フィールドの media_folder（記事の日付のフォルダ）。
// ※ Sveltia の内部の見た目（ボタンの aria-label や textarea の id）に依存しているので、
//   index.html でバージョンを固定している。上げるときは画像ボタンの動作を確認すること。
(() => {
  const CMS = window.CMS;
  const h = CMS.React.createElement;
  const { useEffect, useRef } = CMS.React;

  // 画像を記事に紐付けておくための隠しフィールド。addFile を外から呼べるようにする
  let bridge = null;
  const PhotoUploads = (props) => {
    const valueRef = useRef(props.value);
    valueRef.current = props.value;
    useEffect(() => {
      bridge = {
        addFile: props.addFile,
        remember: (url) => {
          const list = Array.isArray(valueRef.current) ? [...valueRef.current] : [];
          list.push(url);
          valueRef.current = list;
          props.onChange(list);
        },
      };
      return () => { bridge = null; };
    }, [props.addFile, props.onChange]);
    const n = Array.isArray(props.value) ? props.value.length : 0;
    return h('p', { style: { margin: 0, fontSize: '0.85em', opacity: 0.7 } },
      n ? `この記事に追加した画像: ${n}枚` : '本文ツールバーの画像ボタンで追加した画像がここに記録されます');
  };
  CMS.registerFieldType('photo-uploads', PhotoUploads);

  // 最後にカーソルがあった本文の位置を覚えておく
  const lastCaret = new WeakMap();
  document.addEventListener('selectionchange', () => {
    const el = document.activeElement;
    if (el instanceof HTMLTextAreaElement && el.id.endsWith('-plain-text')) {
      lastCaret.set(el, [el.selectionStart, el.selectionEnd]);
    }
  });

  const setTextareaValue = (ta, value) => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, value);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  };

  const insertIntoTextarea = (ta, text) => {
    const [start, end] = lastCaret.get(ta) ?? [ta.value.length, ta.value.length];
    const before = ta.value.slice(0, start);
    const after = ta.value.slice(end);
    // 画像は行として独立させる
    const pre = before && !before.endsWith('\n') ? '\n' : '';
    const post = after.startsWith('\n') ? '' : '\n';
    setTextareaValue(ta, before + pre + text + post + after);
    const pos = (before + pre + text + post).length;
    ta.focus();
    ta.setSelectionRange(pos, pos);
    lastCaret.set(ta, [pos, pos]);
  };

  // ---- 戻るボタン ---------------------------------------------------------------
  // Sveltia の戻るボタンはブラウザの履歴を使うが、iPhone の Safari ではページを再読み込みした後などに
  // 履歴をたどれず、記事一覧に戻れないことがある。記事の編集画面では、履歴を使わず一覧へ直接移動する。
  document.addEventListener(
    'click',
    (event) => {
      const btn = event.target instanceof Element ? event.target.closest('button.back') : null;
      if (!btn) return;
      const m = location.hash.match(/^#\/collections\/([^/]+)\/(?:entries\/.+|new)$/);
      if (!m) return; // 編集画面以外は元の動作のまま
      event.preventDefault();
      event.stopImmediatePropagation();
      location.hash = `#/collections/${m[1]}`;
    },
    true,
  );

  // ---- 動画の変換 -------------------------------------------------------------
  const VIDEO = {
    maxSeconds: 60, // これより長い動画は YouTube を案内する
    maxLongEdge: 1280, // 720p 相当
    bitrate: 1_500_000, // 1分でおよそ 11MB
    maxBytes: 24 * 1024 * 1024, // Cloudflare の 1ファイル 25MB 制限に収める
    // ブラウザで動画を作り直すライブラリ（バージョン固定）
    lib: 'https://cdn.jsdelivr.net/npm/mediabunny@1.65.2/dist/bundles/mediabunny.min.mjs',
  };

  // 変換中の表示（中止ボタン付き）
  const showProgress = (onCancel) => {
    const box = document.createElement('div');
    box.setAttribute('role', 'status');
    box.style.cssText =
      'position:fixed;inset:auto 16px 16px 16px;z-index:99999;padding:12px 16px;border-radius:8px;' +
      'background:rgba(0,0,0,.85);color:#fff;font:14px/1.5 sans-serif;display:flex;gap:12px;align-items:center';
    const text = document.createElement('span');
    text.style.flex = '1';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = '中止';
    cancel.style.cssText = 'font:inherit;padding:4px 12px;border-radius:4px;border:0;cursor:pointer';
    cancel.addEventListener('click', onCancel);
    box.append(text, cancel);
    document.body.append(box);
    return {
      set: (msg) => { text.textContent = msg; },
      close: () => box.remove(),
    };
  };

  class VideoError extends Error {}

  const convertVideo = async (file) => {
    const mb = await import(VIDEO.lib);
    const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
    try {
      const duration = await input.computeDuration();
      if (duration > VIDEO.maxSeconds + 0.5) {
        throw new VideoError(
          `動画が長すぎます（${Math.round(duration)}秒）。直接載せられるのは${VIDEO.maxSeconds}秒までです。\n` +
          '長い動画はYouTubeに限定公開で上げて、そのURLを本文に1行で貼ってください。',
        );
      }
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new VideoError('動画の映像が読み取れませんでした。');

      const w = track.displayWidth;
      const h = track.displayHeight;
      const scale = Math.min(1, VIDEO.maxLongEdge / Math.max(w, h));
      // 偶数にそろえる（エンコーダーの都合）
      const width = Math.max(2, Math.round((w * scale) / 2) * 2);
      const height = Math.max(2, Math.round((h * scale) / 2) * 2);

      // iPhone の Safari を含め、ほとんどの環境で再生できる H.264 を優先する
      const codec = await mb.getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width, height, bitrate: VIDEO.bitrate });
      if (!codec) throw new VideoError('このブラウザでは動画を変換できません。');

      const output = new mb.Output({
        format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }),
        target: new mb.BufferTarget(),
      });
      const conversion = await mb.Conversion.init({
        input,
        output,
        tracks: 'primary',
        video: { width, height, fit: 'fill', codec, bitrate: VIDEO.bitrate, forceTranscode: true },
        // 音声は指定しない: iPhone の AAC などはそのままコピーし、無理なときだけ変換される
        // （ビットレートなどを指定すると必ず変換になり、AAC を作れないブラウザでは音声が消える）
        showWarnings: false,
      });
      if (!conversion.isValid) {
        throw new VideoError('この動画は変換できませんでした。YouTubeに上げて、URLを貼ってください。');
      }

      let canceled = false;
      const progress = showProgress(() => {
        canceled = true;
        conversion.cancel();
      });
      progress.set(`動画を変換中… 0%（${file.name}）`);
      conversion.onProgress = (p) => progress.set(`動画を変換中… ${Math.floor(p * 100)}%（${file.name}）`);
      try {
        await conversion.execute();
      } catch (e) {
        if (canceled) return null;
        throw e;
      } finally {
        progress.close();
      }
      if (canceled) return null;

      const buffer = output.target.buffer;
      if (buffer.byteLength > VIDEO.maxBytes) {
        throw new VideoError(
          `変換しても大きすぎました（${(buffer.byteLength / 1048576).toFixed(1)}MB）。YouTubeに上げて、URLを貼ってください。`,
        );
      }
      const base = (file.name.replace(/\.[^.]+$/, '') || 'video').replace(/[^\w.-]+/g, '_');
      return new File([buffer], `${base}.mp4`, { type: 'video/mp4' });
    } finally {
      input.dispose?.();
    }
  };

  const pickImages = () =>
    new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*,video/*';
      input.multiple = true;
      input.style.display = 'none';
      input.addEventListener('change', () => {
        resolve([...(input.files ?? [])]);
        input.remove();
      });
      input.addEventListener('cancel', () => {
        resolve([]);
        input.remove();
      });
      document.body.append(input);
      input.click();
    });

  const isImageButton = (btn) =>
    btn.getAttribute('aria-controls')?.endsWith('-plain-text') &&
    (btn.getAttribute('aria-label') === 'Image' || btn.textContent.trim() === 'image' || btn.getAttribute('aria-label') === '画像');

  document.addEventListener(
    'click',
    async (event) => {
      const btn = event.target instanceof Element ? event.target.closest('button[aria-controls]') : null;
      if (!btn || !isImageButton(btn)) return;
      const ta = document.getElementById(btn.getAttribute('aria-controls'));
      if (!(ta instanceof HTMLTextAreaElement) || !bridge) return; // 想定外の状態なら元の動作に任せる

      event.preventDefault();
      event.stopImmediatePropagation();

      const files = await pickImages();
      for (const picked of files) {
        try {
          let file;
          if (picked.type.startsWith('video/') || /\.(mov|mp4|m4v|webm)$/i.test(picked.name)) {
            file = await convertVideo(picked);
            if (!file) continue; // 中止
          } else {
            // 一時ファイルが後で消えても困らないよう、すぐにメモリへ読み込んでおく
            file = new File([await picked.arrayBuffer()], picked.name, { type: picked.type, lastModified: picked.lastModified });
          }
          const url = await bridge.addFile(file);
          bridge.remember(url);
          insertIntoTextarea(ta, `![](${url})`);
        } catch (e) {
          alert(e instanceof VideoError ? e.message : `追加できませんでした: ${e?.message ?? e}`);
        }
      }
    },
    true,
  );
})();
