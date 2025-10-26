const { Plugin, MarkdownView, PluginSettingTab, Setting, Notice } = require('obsidian');

const DEFAULT_SETTINGS = {
  autoProcess: true,
  includeAllRTL: false,
  debounceDelay: 300
};

module.exports = class AutoRTLInjector extends Plugin {
  settings;
  debounceTimer;

  async onload() {
    await this.loadSettings();

    console.log("Auto RTL Injector v3.0.0 loaded");

    this.addCommand({
      id: "fix-current-note",
      name: "اعمال RTL روی فایل فعلی",
      callback: () => this.fixCurrentNote()
    });

    if (this.settings.autoProcess) {
      this.registerEvent(
        this.app.vault.on('modify', (file) => {
          const view = this.app.workspace.getActiveViewOfType(MarkdownView);
          if (!view || !view.file || view.file.path !== file.path) return;

          clearTimeout(this.debounceTimer);
          this.debounceTimer = setTimeout(() => {
            this.applyToEditor(view.editor);
          }, this.settings.debounceDelay);
        })
      );
    }

    this.addSettingTab(new AutoRTLInjectorSettingTab(this.app, this));
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  fixCurrentNote() {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view) return;
    this.applyToEditor(view.editor);
  }

  applyToEditor(editor) {
    const lineCount = editor.lineCount();
    let inCodeBlock = false;

    for (let i = 0; i < lineCount; i++) {
      const original = editor.getLine(i);
      
      // تشخیص کد بلاک
      const isFence = /^\s*(```|~~~)/.test(original);
      if (isFence) {
        inCodeBlock = !inCodeBlock;
        continue;
      }
      if (inCodeBlock) continue;

      // اگر خط شامل | باشد → جدول است → هیچ کاری نکن
      if (original.includes('|')) {
        continue;
      }

      // پردازش فقط خطوط عادی و هدینگ‌ها
      const processed = this.injectRTLWithSettings(original);
      if (processed !== original) {
        editor.setLine(i, processed);
      }
    }
  }

  injectRTLWithSettings(line) {
    const rtlRegex = this.settings.includeAllRTL
      ? /[\u0590-\u08FF]/
      : /[\u0621-\u064A\u0671-\u06D3\u06D5\u06E5-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

    const RLM = '\u200F';
    const cleaned = line.replace(/^[\u200E\u200F\u202A-\u202E]+/, '');

    // هدینگ‌ها
    const headingMatch = cleaned.match(/^(\s*#+\s)(.*)$/);
    if (headingMatch) {
      const prefix = headingMatch[1];
      const text = headingMatch[2];
      if (rtlRegex.test(text)) {
        return prefix + RLM + text;
      }
      return cleaned;
    }

    // خطوط معمولی
    if (rtlRegex.test(cleaned) && !cleaned.startsWith(RLM)) {
      return RLM + cleaned;
    }

    return cleaned;
  }

  async processAllFiles() {
    const markdownFiles = this.app.vault.getMarkdownFiles();
    let processedCount = 0;

    for (const file of markdownFiles) {
      const content = await this.app.vault.read(file);
      let lines = content.split('\n');
      let inCodeBlock = false;
      let changed = false;

      for (let i = 0; i < lines.length; i++) {
        const original = lines[i];
        
        const isFence = /^\s*(```|~~~)/.test(original);
        if (isFence) {
          inCodeBlock = !inCodeBlock;
          continue;
        }
        if (inCodeBlock) continue;

        // جدول‌ها را نادیده بگیر
        if (original.includes('|')) {
          continue;
        }

        const processed = this.injectRTLWithSettings(original);
        if (processed !== original) {
          lines[i] = processed;
          changed = true;
        }
      }

      if (changed) {
        await this.app.vault.modify(file, lines.join('\n'));
        processedCount++;
      }
    }

    return processedCount;
  }

  onunload() {
    clearTimeout(this.debounceTimer);
    console.log("Auto RTL Injector unloaded");
  }
};

// تنظیمات
class AutoRTLInjectorSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl('h2', { text: 'Auto RTL Injector Settings' });

    new Setting(containerEl)
      .setName('پردازش خودکار هنگام ذخیره')
      .setDesc('اگر غیرفعال باشد، فقط دستور "اعمال RTL روی فایل فعلی" کار می‌کند.')
      .addToggle(toggle =>
        toggle
          .setValue(this.plugin.settings.autoProcess)
          .onChange(async (value) => {
            this.plugin.settings.autoProcess = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('شامل تمام زبان‌های RTL (عبری، سریانی و...)')
      .setDesc('اگر غیرفعال باشد، فقط فارسی و عربی پردازش می‌شوند.')
      .addToggle(toggle =>
        toggle
          .setValue(this.plugin.settings.includeAllRTL)
          .onChange(async (value) => {
            this.plugin.settings.includeAllRTL = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('تأخیر پردازش خودکار (میلی‌ثانیه)')
      .setDesc('مقادیر کمتر واکنش سریع‌تر، ولی بار پردازشی بیشتری دارند.')
      .addSlider(slider =>
        slider
          .setLimits(100, 1000, 50)
          .setValue(this.plugin.settings.debounceDelay)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.debounceDelay = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('اعمال به تمام فایل‌ها')
      .setDesc('⚠️ این کار ممکن است چند ثانیه طول بکشد و غیرقابل بازگشت است.')
      .addButton(button =>
        button
          .setButtonText('اجرا')
          .setWarning()
          .onClick(async () => {
            new Notice('در حال پردازش تمام فایل‌ها...');
            const count = await this.plugin.processAllFiles();
            new Notice(`پردازش ${count} فایل انجام شد.`);
          })
      );
  }
}