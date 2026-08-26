


import json
import os
import rpyedit_config as config 

def load_settings():
    
    settings_file = config.SETTINGS_FILE_PATH
    default_settings = {
        "api_key": None,
        "mode_selection_method": config.DEFAULT_MODE_SELECTION_METHOD,
        "default_target_language": config.DEFAULT_TARGET_LANG,
        "default_source_language": config.DEFAULT_SOURCE_LANG,
        "default_selected_model": config.DEFAULT_MODEL_NAME,
        "use_detected_target_lang": config.DEFAULT_USE_DETECTED_TARGET_LANG,
        "auto_prepare_project": config.DEFAULT_AUTO_PREPARE_PROJECT,
        
        "window_size_w": 1200, 
        "window_size_h": 800,
        "window_maximized": False,
    }

    if not settings_file.is_file():
        print(f"Файл настроек не найден ({settings_file}). Используются значения по умолчанию.")
        return default_settings.copy()

    try:
        print(f"Загрузка настроек из: {settings_file}")
        with settings_file.open('r', encoding='utf-8') as f:
            loaded_data = json.load(f)
            
            settings = default_settings.copy()
            if isinstance(loaded_data, dict):
                settings.update(loaded_data) 

                
                if settings.get("mode_selection_method") not in ["auto", "manual"]:
                     print(f"Предупреждение: Некорректное значение 'mode_selection_method' ({settings.get('mode_selection_method')}). Сброшено на None.")
                     settings["mode_selection_method"] = None
                if not isinstance(settings.get("use_detected_target_lang"), bool):
                     print(f"Предупреждение: Некорректное значение 'use_detected_target_lang' ({settings.get('use_detected_target_lang')}). Используется значение по умолчанию ({config.DEFAULT_USE_DETECTED_TARGET_LANG}).")
                     settings["use_detected_target_lang"] = config.DEFAULT_USE_DETECTED_TARGET_LANG
                if not isinstance(settings.get("auto_prepare_project"), bool):
                     print(f"Предупреждение: Некорректное значение 'auto_prepare_project' ({settings.get('auto_prepare_project')}). Используется значение по умолчанию ({config.DEFAULT_AUTO_PREPARE_PROJECT}).")
                     settings["auto_prepare_project"] = config.DEFAULT_AUTO_PREPARE_PROJECT
                
                if not isinstance(settings.get("window_size_w"), int):
                    print(f"Предупреждение: Некорректное значение 'window_size_w'. Используется значение по умолчанию.")
                    settings["window_size_w"] = default_settings["window_size_w"]
                if not isinstance(settings.get("window_size_h"), int):
                    print(f"Предупреждение: Некорректное значение 'window_size_h'. Используется значение по умолчанию.")
                    settings["window_size_h"] = default_settings["window_size_h"]
                if not isinstance(settings.get("window_maximized"), bool):
                    print(f"Предупреждение: Некорректное значение 'window_maximized'. Используется значение по умолчанию.")
                    settings["window_maximized"] = default_settings["window_maximized"]

            else:
                print("Предупреждение: Формат файла настроек не является словарем. Используются значения по умолчанию.")
                settings = default_settings.copy() 

            print("Настройки успешно загружены.")
            return settings
    except json.JSONDecodeError:
        print(f"Ошибка: Файл настроек ({settings_file}) поврежден (невалидный JSON). Используются значения по умолчанию.")
        return default_settings.copy()
    except Exception as e:
        print(f"Ошибка при загрузке настроек ({settings_file}): {e}. Используются значения по умолчанию.")
        return default_settings.copy()



def save_settings(settings_data):
    
    settings_file = config.SETTINGS_FILE_PATH
    try:
        print(f"Сохранение настроек в: {settings_file}")
        
        settings_file.parent.mkdir(parents=True, exist_ok=True)
        
        with settings_file.open('w', encoding='utf-8') as f:
            json.dump(settings_data, f, indent=4, ensure_ascii=False)
        print("Настройки успешно сохранены.")
        return True
    except Exception as e:
        print(f"Критическая ошибка при сохранении настроек ({settings_file}): {e}")
        
        return False