cmake_minimum_required(VERSION 3.22)
project(AyahSurface CXX)

add_library(AyahSurface SHARED src/ayah_surface.cpp)

target_compile_features(AyahSurface PRIVATE cxx_std_17)
target_compile_options(AyahSurface PRIVATE -Wall -fno-exceptions -fno-rtti)
target_link_libraries(AyahSurface PRIVATE GLESv3 EGL android log)
