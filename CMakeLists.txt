cmake_minimum_required(VERSION 3.18)
project(sentriva_edge_ai VERSION 0.1.0 LANGUAGES CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
find_package(OpenCV 4 REQUIRED COMPONENTS core imgproc imgcodecs video videoio calib3d)
find_path(ONNXRUNTIME_INCLUDE_DIR onnxruntime_cxx_api.h HINTS "${ONNXRUNTIME_ROOT}/include" REQUIRED)
find_library(ONNXRUNTIME_LIBRARY onnxruntime HINTS "${ONNXRUNTIME_ROOT}/lib" REQUIRED)
find_path(JSON_INCLUDE_DIR nlohmann/json.hpp HINTS "${SENTRIVA_INCLUDE_ROOT}" REQUIRED)
add_library(sentriva_core
    edge-engine/src/calibration/geometry.cpp
    edge-engine/src/collision/collision.cpp
    edge-engine/src/tracking/tracker.cpp
    edge-engine/src/zones/zones.cpp
    edge-engine/src/speed/speed.cpp
    edge-engine/src/events/events.cpp
    edge-engine/src/runtime/pipeline.cpp)
target_include_directories(sentriva_core PUBLIC edge-engine/include ${OpenCV_INCLUDE_DIRS} ${JSON_INCLUDE_DIR})
target_link_libraries(sentriva_core PUBLIC ${OpenCV_LIBS})
target_compile_options(sentriva_core PRIVATE -Wall -Wextra -Wpedantic)
find_path(FFMPEG_INCLUDE_DIR libavformat/avformat.h HINTS "${SENTRIVA_FFMPEG_ROOT}/include" REQUIRED)
foreach(component avformat avcodec avutil swscale)
    find_library(FFMPEG_${component} ${component} HINTS "${SENTRIVA_FFMPEG_ROOT}/lib" REQUIRED)
endforeach()
add_executable(sentriva-engine edge-engine/src/runtime/main.cpp
    edge-engine/adapters/onnx/onnx.cpp edge-engine/adapters/video/video.cpp)
target_include_directories(sentriva-engine PRIVATE ${ONNXRUNTIME_INCLUDE_DIR} ${FFMPEG_INCLUDE_DIR})
target_link_libraries(sentriva-engine PRIVATE sentriva_core ${ONNXRUNTIME_LIBRARY}
    ${FFMPEG_avformat} ${FFMPEG_avcodec} ${FFMPEG_avutil} ${FFMPEG_swscale})
target_compile_options(sentriva-engine PRIVATE -Wall -Wextra -Wpedantic)
install(TARGETS sentriva-engine RUNTIME DESTINATION bin)
include(CTest)
if(BUILD_TESTING)
    add_executable(sentriva-tests edge-engine/tests/test_engine.cpp)
    target_link_libraries(sentriva-tests PRIVATE sentriva_core)
    add_test(NAME engine-algorithms COMMAND sentriva-tests)
endif()
