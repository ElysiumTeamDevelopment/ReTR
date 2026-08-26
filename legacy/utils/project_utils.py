import os
import sys
import subprocess
import time
import shutil
import runpy
from pathlib import Path
from typing import List, Tuple
import io 

import rpyedit_config as config

def _is_tool_available(name):

    return shutil.which(name) is not None

UNRPA_COMMAND = None
if _is_tool_available("unrpa"):
    UNRPA_COMMAND = "unrpa"
    print("INFO: Команда 'unrpa' найдена в системном PATH.")

else:

    try:

        result = subprocess.run([sys.executable, "-m", "unrpa", "--version"], capture_output=True, text=True, check=False, timeout=5)
        if result.returncode == 0 or "usage: unrpa" in result.stderr.lower() or "usage: __main__.py" in result.stderr.lower(): 
            UNRPA_COMMAND = [sys.executable, "-m", "unrpa"] 
            print("INFO: Модуль 'unrpa' доступен через 'python -m unrpa'.")
        else:
            print("WARNING: Команда 'unrpa' не найдена в PATH и не доступна через 'python -m unrpa'. Распаковка *.rpa будет недоступна.")
            print(f"         Проверьте установку 'unrpa' (pip install unrpa) и переменную окружения PATH.")
            print(f"         (Код возврата python -m unrpa --version: {result.returncode}, stderr: {result.stderr[:100]}...)")

    except FileNotFoundError:
         print(f"WARNING: Интерпретатор Python '{sys.executable}' не найден. Невозможно проверить 'python -m unrpa'.")
    except subprocess.TimeoutExpired:
         print("WARNING: Проверка 'python -m unrpa' заняла слишком много времени.")
    except Exception as e:
         print(f"WARNING: Ошибка при проверке 'python -m unrpa': {e}")

UNRPA_AVAILABLE = UNRPA_COMMAND is not None

_CURRENT_DIR = Path(__file__).parent
UNRPYC_LIB_DIR = _CURRENT_DIR / "unrpyc_lib" 
UNRPYC_SCRIPT_PATH = UNRPYC_LIB_DIR / "unrpyc.py" 

if UNRPYC_SCRIPT_PATH.is_file():
    UNRPYC_AVAILABLE = True

    if not (UNRPYC_LIB_DIR / "decompiler").is_dir():
         print(f"WARNING: Скрипт '{UNRPYC_SCRIPT_PATH.name}' найден, но папка 'decompiler' отсутствует в '{UNRPYC_LIB_DIR}'.")
         print("         Убедитесь, что вы скопировали ВСЕ содержимое unrpyc в папку 'unrpyc_lib'.")

    else:
         print(f"INFO: Скрипт декомпилятора '{UNRPYC_SCRIPT_PATH.name}' и папка 'decompiler' найдены в '{UNRPYC_LIB_DIR}'.")

else:
    UNRPYC_AVAILABLE = False
    print(f"WARNING: Скрипт декомпилятора '{UNRPYC_SCRIPT_PATH.name}' не найден в '{UNRPYC_LIB_DIR}'.")
    print("         Декомпиляция *.rpyc будет недоступна.")
    print("         Поместите ПОЛНУЮ библиотеку unrpyc (включая папку decompiler) в папку 'utils/unrpyc_lib'.")

def _extract_single_rpa(rpa_path: Path, project_path: Path, force_extract: bool = False) -> Tuple[bool, str]:

    if not UNRPA_AVAILABLE:
        return False, "Команда unrpa недоступна."

    marker_file = rpa_path.with_suffix(rpa_path.suffix + '.extracted_by_rpyedit')

    if not force_extract and marker_file.exists():
        return True, f"Архив '{rpa_path.name}' уже был распакован ранее (найден маркер)."

    game_dir = project_path / "game"
    if not game_dir.is_dir():

        print(f"WARNING: Папка 'game' не найдена в {project_path}. Распаковка будет выполнена с CWD={project_path}.")
        target_cwd = project_path
    else:
        target_cwd = game_dir

    print(f"INFO: Попытка распаковки архива: {rpa_path} (CWD будет установлен в: {target_cwd})")

    command_base = []
    if isinstance(UNRPA_COMMAND, list):
        command_base.extend(UNRPA_COMMAND)
    else:
        command_base.append(UNRPA_COMMAND)
    command = command_base + [str(rpa_path)]

    print(f"DEBUG: Запускаем команду: {' '.join(map(str, command))}")
    print(f"DEBUG: в директории CWD: {target_cwd}") 

    try:

        result = subprocess.run(
            command,
            capture_output=True,
            text=True,
            check=False,
            encoding='utf-8',
            cwd=str(target_cwd), 
            timeout=300
        )

        if result.returncode == 0:

             stderr_lower = result.stderr.lower()
             stdout_lower = result.stdout.lower()
             if "no such file" in stderr_lower or "no such file" in stdout_lower:

                   error_message = f"Команда unrpa сообщила 'No such file' для {rpa_path.name} при запуске из {target_cwd}.\n--- STDERR ---\n{result.stderr.strip()}\n--- STDOUT ---\n{result.stdout.strip()}"
                   print(f"ERROR: {error_message}")
                   return False, f"Ошибка unrpa 'No such file' для {rpa_path.name}. См. консоль."
             elif "error:" in stderr_lower or "error:" in stdout_lower or "failed" in stderr_lower or "failed" in stdout_lower:
                  error_message = f"Команда unrpa для {rpa_path.name} вернула код 0, но в выводе есть ошибки:\n--- STDERR ---\n{result.stderr.strip()}\n--- STDOUT ---\n{result.stdout.strip()}"
                  print(f"WARNING: {error_message}")
                  return False, f"Ошибка unrpa для {rpa_path.name} (Код: 0, но есть ошибки в выводе). См. консоль."
             else:
                  print(f"INFO: Команда unrpa для {rpa_path.name} в папке {target_cwd} завершилась успешно.")
                  try:
                      marker_file.touch()
                  except OSError as e:
                      print(f"WARNING: Не удалось создать маркерный файл {marker_file}: {e}")
                  return True, f"Архив '{rpa_path.name}' успешно обработан командой unrpa."
        else:

            error_message = f"Ошибка при распаковке {rpa_path.name} командой unrpa (Код: {result.returncode}):\n--- STDERR ---\n{result.stderr.strip()}\n--- STDOUT ---\n{result.stdout.strip()}"
            print(f"ERROR: {error_message}")
            return False, f"Ошибка unrpa для {rpa_path.name} (Код: {result.returncode}). См. консоль."

    except subprocess.TimeoutExpired:
        error_message = f"Ошибка: Распаковка {rpa_path.name} в {target_cwd} заняла слишком много времени (> 5 минут)."
        print(f"ERROR: {error_message}")
        return False, error_message
    except FileNotFoundError:
        error_message = f"Ошибка: Не найдена команда '{command[0]}' при попытке запуска из {target_cwd}."
        print(f"ERROR: {error_message}")
        return False, error_message
    except Exception as e:
        error_message = f"Неожиданная ошибка при запуске unrpa для {rpa_path.name} в {target_cwd}: {e}"
        print(f"ERROR: {error_message}")
        return False, error_message

def _decompile_single_rpyc(rpyc_path: Path, force_decompile: bool = False) -> Tuple[bool, str]:

    if not UNRPYC_AVAILABLE:
        return False, "Скрипт декомпилятора unrpyc не найден."

    rpy_path = rpyc_path.with_suffix(".rpy")

    if not force_decompile and rpy_path.exists():
        return True, f"Файл '{rpyc_path.name}' уже декомпилирован (найден '{rpy_path.name}')."

    print(f"INFO: Попытка декомпиляции через runpy: {rpyc_path} (в папке {rpyc_path.parent})")

    args_for_unrpyc = [
        str(UNRPYC_SCRIPT_PATH), 
        str(rpyc_path),         
        "--clobber"             
    ]

    original_argv = sys.argv
    original_stdout = sys.stdout
    original_stderr = sys.stderr
    redirected_stdout = io.StringIO()
    redirected_stderr = io.StringIO()
    exit_code = 0
    runpy_error = None
    original_cwd = os.getcwd()
    rpyc_dir = rpyc_path.parent

    unrpyc_lib_path_str = str(UNRPYC_LIB_DIR.resolve()) 
    path_added = False
    if unrpyc_lib_path_str not in sys.path:
        sys.path.insert(0, unrpyc_lib_path_str) 
        path_added = True
        print(f"DEBUG: Временно добавлен путь в sys.path: {unrpyc_lib_path_str}")

    os.chdir(str(rpyc_dir))
    print(f"DEBUG: CWD временно изменен на: {rpyc_dir}")

    try:
        sys.argv = args_for_unrpyc
        sys.stdout = redirected_stdout
        sys.stderr = redirected_stderr

        print(f"DEBUG: Запуск runpy.run_path('{str(UNRPYC_SCRIPT_PATH)}') с argv: {sys.argv}")
        runpy.run_path(str(UNRPYC_SCRIPT_PATH), run_name='__main__')

    except SystemExit as e:
        exit_code = e.code if isinstance(e.code, int) else 1
        print(f"DEBUG: runpy завершился с SystemExit, код: {exit_code}")
    except Exception as e:
        exit_code = 1
        runpy_error = e
        print(f"ERROR: Исключение во время выполнения runpy для {rpyc_path.name}: {e}")

        import traceback
        traceback.print_exc()
    finally:

        if path_added and unrpyc_lib_path_str in sys.path:
            try:
                 sys.path.remove(unrpyc_lib_path_str)
                 print(f"DEBUG: Путь удален из sys.path: {unrpyc_lib_path_str}")
            except ValueError: 
                 print(f"WARNING: Не удалось удалить путь из sys.path: {unrpyc_lib_path_str}")

        sys.argv = original_argv
        sys.stdout = original_stdout
        sys.stderr = original_stderr
        os.chdir(original_cwd)
        print(f"DEBUG: CWD восстановлен: {original_cwd}")

    stdout_content = redirected_stdout.getvalue()
    stderr_content = redirected_stderr.getvalue()
    if stdout_content: print(f"DEBUG: [runpy stdout] {stdout_content.strip()}")
    if stderr_content: print(f"DEBUG: [runpy stderr] {stderr_content.strip()}")

    if exit_code == 0 and runpy_error is None:
        if rpy_path.exists():
             print(f"INFO: Файл {rpyc_path.name} успешно декомпилирован через runpy в {rpy_path.name}.")
             return True, f"Файл '{rpyc_path.name}' успешно декомпилирован."
        else:
             warning_message = f"runpy для {rpyc_path.name} завершился успешно (Код 0), но файл {rpy_path.name} не найден в {rpyc_dir}. Возможно, файл был пуст или содержал только python-блок."
             print(f"WARNING: {warning_message}")
             return True, warning_message
    else:
        error_detail = stderr_content.strip() if stderr_content else stdout_content.strip()
        if runpy_error: error_detail = f"{error_detail}\nPython Exception: {runpy_error}"
        error_message = f"Ошибка при декомпиляции {rpyc_path.name} через runpy (Код: {exit_code}): {error_detail}"
        print(f"ERROR: {error_message}")
        short_error = f"Ошибка unrpyc(runpy) для {rpyc_path.name} (Код: {exit_code}). См. консоль."
        return False, short_error

def prepare_project_files(project_path_str: str, settings: dict) -> dict:

    project_path = Path(project_path_str)

    results = {
        "rpa_processed": 0, "rpa_skipped": 0, "rpa_errors": 0, "rpa_error_details": [],
        "rpyc_processed": 0, "rpyc_skipped": 0, "rpyc_errors": 0, "rpyc_error_details": [],
        "unrpa_available": UNRPA_AVAILABLE, "unrpyc_available": UNRPYC_AVAILABLE,
        "preparation_skipped_by_setting": False 
    }

    if not project_path.is_dir():
        results["error"] = f"Путь проекта не найден или не является папкой: {project_path_str}"
        return results

    auto_prepare_enabled = settings.get("auto_prepare_project", config.DEFAULT_AUTO_PREPARE_PROJECT)
    if not auto_prepare_enabled:
        print("INFO: Автоматическая подготовка проекта отключена в настройках.")
        results["preparation_skipped_by_setting"] = True
        return results 

    print("-" * 20)
    print(f"Начало подготовки файлов проекта: {project_path}")

    rpa_files = list(project_path.rglob("*.rpa"))
    if rpa_files:
        if UNRPA_AVAILABLE:
            print(f"Найдено {len(rpa_files)} *.rpa файлов. Обработка...")
            for rpa_file in rpa_files:
                success, message = _extract_single_rpa(rpa_file, project_path)
                if "уже был распакован" in message:
                    results["rpa_skipped"] += 1
                elif success:
                    results["rpa_processed"] += 1
                else:
                    results["rpa_errors"] += 1
                    results["rpa_error_details"].append(f"{rpa_file.name}: {message}")
        else:
            print(f"WARNING: Найдено {len(rpa_files)} *.rpa файлов, но unrpa недоступна. Распаковка пропущена.")
            results["rpa_errors"] = len(rpa_files) 
            results["rpa_error_details"].append("Библиотека unrpa не установлена.")

    rpyc_files = [p for p in project_path.rglob("*.rpyc") if "__pycache__" not in p.parts]

    if rpyc_files:
        if UNRPYC_AVAILABLE:
            print(f"Найдено {len(rpyc_files)} *.rpyc файлов (вне __pycache__). Обработка...")
            for rpyc_file in rpyc_files:
                success, message = _decompile_single_rpyc(rpyc_file)
                if "уже декомпилирован" in message:
                    results["rpyc_skipped"] += 1
                elif success:
                    results["rpyc_processed"] += 1
                else:
                    results["rpyc_errors"] += 1
                    results["rpyc_error_details"].append(f"{rpyc_file.name}: {message}")
        else:
            print(f"WARNING: Найдено {len(rpyc_files)} *.rpyc файлов, но скрипт декомпилятора не найден. Декомпиляция пропущена.")
            results["rpyc_errors"] = len(rpyc_files) 
            results["rpyc_error_details"].append(f"Скрипт {UNRPYC_SCRIPT_PATH.name} не найден.")

    print("Подготовка файлов проекта завершена.")
    print(f"  RPA: обработано={results['rpa_processed']}, пропущено={results['rpa_skipped']}, ошибки={results['rpa_errors']}")
    print(f"  RPYC: обработано={results['rpyc_processed']}, пропущено={results['rpyc_skipped']}, ошибки={results['rpyc_errors']}")
    print("-" * 20)
    return results

if __name__ == "__main__":
    test_project_dir = input("Введите путь к тестовой папке проекта Ren'Py: ")
    if Path(test_project_dir).is_dir():
        prep_results = prepare_project_files(test_project_dir)
        print("\nИтоги подготовки:")
        print(f"  Доступность unrpa: {prep_results['unrpa_available']}")
        print(f"  Доступность unrpyc: {prep_results['unrpyc_available']}")
        print(f"  RPA Обработано: {prep_results['rpa_processed']}")
        print(f"  RPA Пропущено: {prep_results['rpa_skipped']}")
        print(f"  RPA Ошибки: {prep_results['rpa_errors']}")
        if prep_results['rpa_error_details']:
            print("    Детали ошибок RPA:")
            for detail in prep_results['rpa_error_details']: print(f"      - {detail}")
        print(f"  RPYC Обработано: {prep_results['rpyc_processed']}")
        print(f"  RPYC Пропущено: {prep_results['rpyc_skipped']}")
        print(f"  RPYC Ошибки: {prep_results['rpyc_errors']}")
        if prep_results['rpyc_error_details']:
            print("    Детали ошибок RPYC:")
            for detail in prep_results['rpyc_error_details']: print(f"      - {detail}")
    else:
        print("Указанный путь не является папкой.")